'use client';

import { useEffect, useState, useCallback, Suspense } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Tesseract from 'tesseract.js';
import { calculateLoanSchedule } from '@/lib/loan-schedule';
import {
  ArrowLeft,
  Lock,
  Sparkles,
  CheckCircle2,
  XCircle,
  Clock,
  Printer,
  Upload,
  ExternalLink,
  CalendarRange,
} from 'lucide-react';

interface Loan {
  id: string;
  lender_id: string;
  borrower_id: string | null;
  borrower_name: string;
  introducer_name: string | null;
  principal_amount: number;
  fixed_fee: number;
  interest_type?: 'FIXED' | 'SIMPLE' | 'COMPOUND' | null;
  interest_rate?: number | null;
  rate_period?: 'MONTHLY' | 'YEARLY' | null;
  duration_months?: number | null;
  due_date: string;
  status: string;
  otp_verified_at: string | null;
}

interface Repayment {
  id: string;
  amount: number;
  utr_number: string;
  receipt_url: string | null;
  status: string;
  created_at?: string;
}

function getRemainingMonthsFromDueDate(dueDateStr: string, fallbackMonths: number): number {
  if (!dueDateStr) return Math.max(1, fallbackMonths);
  const now = new Date();
  const due = new Date(`${dueDateStr}T23:59:59`);
  if (Number.isNaN(due.getTime())) return Math.max(1, fallbackMonths);

  const yearDiff = due.getFullYear() - now.getFullYear();
  const monthDiff = due.getMonth() - now.getMonth();
  const totalMonths = yearDiff * 12 + monthDiff;
  return Math.max(1, totalMonths);
}

function LoanLedgerContent() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [supabase, setSupabase] = useState<ReturnType<typeof createClient> | null>(null);
  const [loan, setLoan] = useState<Loan | null>(null);
  const [lenderUpi, setLenderUpi] = useState<string | null>(null);
  const [repayments, setRepayments] = useState<Repayment[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Repayment Form + Local OCR State
  const [amount, setAmount] = useState('');
  const [utr, setUtr] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [scanning, setScanning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    setSupabase(createClient());
  }, []);

  const loadLedger = useCallback(async () => {
    if (!supabase || !id) return;
    setError('');
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      router.push('/login');
      return;
    }
    setUserId(user.id);

    const { data: loanData, error: loanErr } = await supabase
      .from('loans')
      .select('*')
      .eq('id', id)
      .single();

    if (loanErr) {
      setError(loanErr.message);
    }

    if (loanData) {
      setLoan(loanData);
      const { data: lenderProfile } = await supabase
        .from('profiles')
        .select('upi_id')
        .eq('id', loanData.lender_id)
        .single();
      setLenderUpi(lenderProfile?.upi_id || null);
    }

    const { data: repData, error: repErr } = await supabase
      .from('repayments')
      .select('*')
      .eq('loan_id', id);

    if (repErr) {
      setError(repErr.message);
      setRepayments([]);
    } else {
      setRepayments(repData || []);
    }
    setLoading(false);
  }, [id, router, supabase]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  // 1. Scan UPI Screenshot Locally with Tesseract.js
  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    setError('');
    setSuccessMsg('');
    setScanning(true);

    try {
      const {
        data: { text },
      } = await Tesseract.recognize(selected, 'eng');

      const utrMatch = text.match(/\b\d{12}\b/);
      const foundUtr = utrMatch ? utrMatch[0] : '';

      const amountMatch = text.match(/(?:₹|Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
      const foundAmount = amountMatch ? amountMatch[1].replace(/,/g, '') : '';

      if (foundAmount) setAmount(foundAmount);
      if (foundUtr) setUtr(foundUtr);

      if (foundAmount || foundUtr) {
        setSuccessMsg('Local OCR scanned your receipt! Please verify the Amount & UTR below.');
      } else {
        setSuccessMsg(
          'Screenshot attached! Could not auto-read text clearly — please enter Amount & UTR manually.'
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not scan receipt');
    } finally {
      setScanning(false);
    }
  }

  // 2. Submit Repayment Proof
  async function handleSubmitRepayment(e: React.FormEvent) {
    e.preventDefault();
    if (!loan || !userId || !supabase) return;
    setError('');
    setSuccessMsg('');

    const cleanUtr = utr.replace(/\D/g, '');
    if (cleanUtr.length !== 12) {
      setError('UTR number must be exactly 12 digits.');
      return;
    }

    setSubmitting(true);
    try {
      let receiptPath: string | null = null;

      if (file) {
        const ext = file.name.split('.').pop() || 'png';
        const fileName = `${loan.id}/${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from('receipts')
          .upload(fileName, file);
        if (uploadError) throw uploadError;
        receiptPath = fileName;
      }

      const { error: insertError } = await supabase.from('repayments').insert({
        loan_id: loan.id,
        submitted_by: userId,
        amount: Number(amount),
        utr_number: cleanUtr,
        receipt_url: receiptPath,
        status: 'PENDING_VERIFICATION',
      });

      if (insertError) throw insertError;

      await supabase.from('audit_logs').insert({
        loan_id: loan.id,
        actor_id: userId,
        action: 'REPAYMENT_SUBMITTED',
        details: { amount: Number(amount), utr_number: cleanUtr },
      });

      setAmount('');
      setUtr('');
      setFile(null);
      setSuccessMsg('Repayment submitted! Waiting for lender verification.');
      await loadLedger();
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Failed to submit repayment';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  // 3. Lender Verify / Reject Repayment
  async function handleVerify(repayment: Repayment, newStatus: 'VERIFIED' | 'REJECTED') {
    if (!loan || !userId || !supabase) return;
    setError('');

    const schedule = calculateLoanSchedule({
      principal: Number(loan.principal_amount),
      fixedFee: Number(loan.fixed_fee || 0),
      interestType: loan.interest_type || 'FIXED',
      interestRate: Number(loan.interest_rate || 0),
      ratePeriod: loan.rate_period || 'MONTHLY',
      durationMonths: Number(loan.duration_months || 1),
    });

    const { error: updateErr } = await supabase
      .from('repayments')
      .update({ status: newStatus })
      .eq('id', repayment.id);

    if (updateErr) {
      setError(updateErr.message);
      return;
    }

    await supabase.from('audit_logs').insert({
      loan_id: loan.id,
      actor_id: userId,
      action: newStatus === 'VERIFIED' ? 'REPAYMENT_VERIFIED' : 'REPAYMENT_REJECTED',
      details: { repayment_id: repayment.id, amount: repayment.amount, utr: repayment.utr_number },
    });

    if (newStatus === 'VERIFIED') {
      const alreadyVerified = repayments
        .filter((r) => r.status === 'VERIFIED')
        .reduce((sum, r) => sum + Number(r.amount), 0);

      if (alreadyVerified + Number(repayment.amount) >= schedule.totalPayable) {
        await supabase.from('loans').update({ status: 'SETTLED' }).eq('id', loan.id);
      }
    }

    await loadLedger();
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center">
        Loading UPI Ledger...
      </div>
    );
  }

  if (!loan) {
    return (
      <div className="min-h-screen bg-slate-950 text-red-400 flex items-center justify-center">
        Loan not found.
      </div>
    );
  }

  const isLender = userId === loan.lender_id;

  const schedule = calculateLoanSchedule({
    principal: Number(loan.principal_amount),
    fixedFee: Number(loan.fixed_fee || 0),
    interestType: loan.interest_type || 'FIXED',
    interestRate: Number(loan.interest_rate || 0),
    ratePeriod: loan.rate_period || 'MONTHLY',
    durationMonths: Number(loan.duration_months || 1),
  });

  const totalPayable = schedule.totalPayable;
  const totalVerified = repayments
    .filter((r) => r.status === 'VERIFIED')
    .reduce((sum, r) => sum + Number(r.amount), 0);
  const remaining = Math.max(0, totalPayable - totalVerified);

  const monthsLeft = getRemainingMonthsFromDueDate(loan.due_date, schedule.months);
  const suggestedMonthlyRemaining = remaining > 0 ? Math.ceil(remaining / monthsLeft) : 0;

  const monthlyTotalsMap = new Map<string, { label: string; total: number; count: number }>();

  for (const rep of repayments) {
    if (rep.status !== 'VERIFIED') continue;
    const dateObj =
      rep.created_at && !Number.isNaN(new Date(rep.created_at).getTime())
        ? new Date(rep.created_at)
        : new Date();
    const key = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}`;
    const label = dateObj.toLocaleString('en-IN', {
      month: 'short',
      year: 'numeric',
    });

    const existing = monthlyTotalsMap.get(key) || {
      label,
      total: 0,
      count: 0,
    };
    existing.total += Number(rep.amount);
    existing.count += 1;
    monthlyTotalsMap.set(key, existing);
  }

  const monthlyBreakdown = Array.from(monthlyTotalsMap.entries()).sort((a, b) =>
    b[0].localeCompare(a[0])
  );

  const upiDeepLink = lenderUpi
    ? `upi://pay?pa=${encodeURIComponent(lenderUpi)}&pn=FairLoan&am=${remaining}&cu=INR`
    : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Top Bar */}
        <div className="flex items-center justify-between print:hidden">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Dashboard
          </Link>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
          >
            <Printer className="w-4 h-4 text-emerald-400" /> Export Dispute PDF
          </button>
        </div>

        {/* Summary Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                {isLender ? 'You Lent' : 'You Borrowed'}
              </span>
              <h1 className="text-2xl font-bold mt-1">
                ₹{totalPayable.toLocaleString()} — {loan.borrower_name}
              </h1>
            </div>
            <span className="inline-flex items-center gap-1 text-xs px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
              <Lock className="w-3.5 h-3.5" /> {loan.status}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-4 bg-slate-800/60 p-4 rounded-xl text-center">
            <div>
              <p className="text-xs text-slate-400">Locked Total (w/ Interest)</p>
              <p className="text-lg font-bold">₹{totalPayable.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Verified Paid</p>
              <p className="text-lg font-bold text-emerald-400">
                ₹{totalVerified.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Remaining</p>
              <p className="text-lg font-bold text-amber-400">₹{remaining.toLocaleString()}</p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-400">
            <span>Principal: ₹{Number(loan.principal_amount).toLocaleString()}</span>
            <span>Interest: ₹{schedule.interestAmount.toLocaleString()}</span>
            {Number(loan.fixed_fee || 0) > 0 && (
              <span>Fee: ₹{Number(loan.fixed_fee).toLocaleString()}</span>
            )}
            <span>
              Mode: {loan.interest_type || 'FIXED'}
              {loan.interest_type && loan.interest_type !== 'FIXED'
                ? ` (${loan.interest_rate || 0}% ${
                    (loan.rate_period || 'MONTHLY') === 'MONTHLY' ? '/mo' : '/yr'
                  })`
                : ''}
            </span>
            <span>Tenure: {schedule.months} mos</span>
            <span>Due: {loan.due_date}</span>
            {loan.introducer_name && (
              <span className="text-indigo-400">
                Introducer: {loan.introducer_name} (No Liability)
              </span>
            )}
          </div>
        </div>

        {/* Automatic Monthly Repayment & Pace Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <CalendarRange className="w-5 h-5 text-emerald-400" /> Monthly Repayment Tracker
            </h2>
            <span className="text-xs text-slate-400">
              Target pace: ₹{schedule.estimatedMonthly.toLocaleString()}/mo • Est. needed now:{' '}
              <strong className="text-amber-400">
                ₹{suggestedMonthlyRemaining.toLocaleString()}/mo
              </strong>{' '}
              over {monthsLeft} {monthsLeft === 1 ? 'mo' : 'mos'}
            </span>
          </div>

          {monthlyBreakdown.length === 0 ? (
            <p className="text-xs text-slate-400">
              Verified monthly payments will appear here automatically once a repayment is verified.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {monthlyBreakdown.map(([monthKey, info]) => (
                <div
                  key={monthKey}
                  className="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-200">{info.label}</p>
                    <p className="text-xs text-slate-400">
                      {info.count} verified {info.count === 1 ? 'payment' : 'payments'}
                    </p>
                  </div>
                  <p className="text-base font-bold text-emerald-400">
                    ₹{info.total.toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Borrower Section: 1-Tap UPI + Local OCR Upload */}
        {!isLender && remaining > 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 print:hidden">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-emerald-400" /> Record UPI Payment (Local OCR)
              </h2>
              {upiDeepLink && (
                <a
                  href={upiDeepLink}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-semibold hover:bg-emerald-500/25"
                >
                  Pay ₹{remaining} via UPI <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
                {error}
              </div>
            )}
            {successMsg && (
              <div className="mb-4 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs">
                {successMsg}
              </div>
            )}

            <form onSubmit={handleSubmitRepayment} className="space-y-4">
              <label className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-slate-700 hover:border-emerald-400 rounded-xl cursor-pointer bg-slate-800/40 transition">
                <Upload className="w-6 h-6 text-emerald-400 mb-2" />
                <span className="text-sm font-medium">
                  {scanning
                    ? 'Scanning screenshot locally...'
                    : file
                    ? file.name
                    : 'Upload UPI Screenshot (Auto-fills Amount & UTR)'}
                </span>
                <span className="text-xs text-slate-400 mt-1">
                  PhonePe, GPay, Paytm, or BHIM receipt
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Amount Paid (₹)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="Auto-filled or enter manually"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">12-Digit UTR Number</label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={utr}
                    onChange={(e) => setUtr(e.target.value)}
                    placeholder="e.g. 412345678901"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || scanning}
                className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition disabled:opacity-50"
              >
                {submitting ? 'Submitting Proof...' : 'Submit Repayment for Lender Verification'}
              </button>
            </form>
          </div>
        )}

        {/* Repayment Ledger History */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
          <h2 className="text-lg font-bold mb-4">UPI Repayment Ledger ({repayments.length})</h2>
          {repayments.length === 0 ? (
            <p className="text-sm text-slate-400">No repayments recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {repayments.map((rep) => (
                <div
                  key={rep.id}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-xl bg-slate-800/60 border border-slate-700/60"
                >
                  <div>
                    <p className="font-bold text-base">₹{Number(rep.amount).toLocaleString()}</p>
                    <p className="text-xs text-slate-400">
                      UTR: <span className="font-mono text-slate-200">{rep.utr_number}</span>
                      {rep.created_at && !Number.isNaN(new Date(rep.created_at).getTime())
                        ? ` • ${new Date(rep.created_at).toLocaleString()}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {rep.status === 'VERIFIED' && (
                      <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                      </span>
                    )}
                    {rep.status === 'REJECTED' && (
                      <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-red-500/15 text-red-400">
                        <XCircle className="w-3.5 h-3.5" /> Rejected
                      </span>
                    )}
                    {rep.status === 'PENDING_VERIFICATION' && (
                      <>
                        {isLender ? (
                          <div className="flex gap-2 print:hidden">
                            <button
                              onClick={() => handleVerify(rep, 'VERIFIED')}
                              className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                            >
                              Verify
                            </button>
                            <button
                              onClick={() => handleVerify(rep, 'REJECTED')}
                              className="px-3 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-400 text-xs font-semibold"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-400">
                            <Clock className="w-3.5 h-3.5" /> Pending Lender Check
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function LoanLedgerPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center">
          Loading UPI Ledger...
        </div>
      }
    >
      <LoanLedgerContent />
    </Suspense>
  );
}