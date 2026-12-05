'use client';

import { useEffect, useState, Suspense } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { calculateLoanSchedule } from '@/lib/loan-schedule';
import { ShieldCheck, Users, Copy, Check, Lock, LogOut } from 'lucide-react';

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
}

function AcceptLoanContent() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [supabase, setSupabase] = useState<ReturnType<typeof createClient> | null>(null);
  const [loan, setLoan] = useState<Loan | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setSupabase(createClient());
  }, []);

  useEffect(() => {
    if (!supabase || !id) return;
    let active = true;

    async function loadData() {
      const {
        data: { user },
      } = await supabase!.auth.getUser();

      if (!active) return;
      setUserId(user?.id ?? null);
      setUserEmail(user?.email ?? null);

      const { data: loanData, error: loanErr } = await supabase!
        .from('loans')
        .select('*')
        .eq('id', id)
        .single();

      if (!active) return;
      if (loanErr || !loanData) {
        setError('Loan not found or you need to log in first.');
      } else {
        setLoan(loanData);
      }
      setLoading(false);
    }

    loadData();
    return () => {
      active = false;
    };
  }, [id, supabase]);

  async function handleAccept() {
    if (!loan || !userId || !supabase) return;
    setAccepting(true);
    setError('');

    const { error: updateErr } = await supabase
      .from('loans')
      .update({
        borrower_id: userId,
        status: 'ACTIVE_LOCKED',
        otp_verified_at: new Date().toISOString(),
      })
      .eq('id', loan.id)
      .eq('status', 'PENDING_OTP');

    if (updateErr) {
      setError(updateErr.message);
      setAccepting(false);
      return;
    }

    await supabase.from('audit_logs').insert({
      loan_id: loan.id,
      actor_id: userId,
      action: 'LOAN_LOCKED',
      details: { borrower_email: userEmail },
    });

    router.push(`/loans/${loan.id}`);
  }

  async function handleSwitchAccount() {
    if (!supabase) return;
    await supabase.auth.signOut();
    router.push('/login');
  }

  function handleCopy() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center">
        Loading Digital Handshake...
      </div>
    );
  }

  if (!loan) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 gap-4">
        <p className="text-red-400 text-sm">{error || 'Loan not found.'}</p>
        <Link
          href="/login"
          className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-sm"
        >
          Go to Login / Sign Up
        </Link>
      </div>
    );
  }

  const schedule = calculateLoanSchedule({
    principal: Number(loan.principal_amount),
    fixedFee: Number(loan.fixed_fee || 0),
    interestType: loan.interest_type || 'FIXED',
    interestRate: Number(loan.interest_rate || 0),
    ratePeriod: loan.rate_period || 'MONTHLY',
    durationMonths: Number(loan.duration_months || 1),
  });

  const totalPayable = schedule.totalPayable;
  const isLender = userId === loan.lender_id;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-emerald-400" />
            <h1 className="text-xl font-bold">Digital Handshake</h1>
          </div>
          <span className="text-xs text-slate-400 truncate max-w-[160px]">
            {userEmail ? userEmail : 'Not logged in'}
          </span>
        </div>

        <div className="bg-slate-800/60 rounded-xl p-4 space-y-2.5 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-400">Borrower</span>
            <span className="font-semibold">{loan.borrower_name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Principal</span>
            <span className="font-semibold">₹{Number(loan.principal_amount).toLocaleString()}</span>
          </div>
          {Number(loan.fixed_fee || 0) > 0 && (
            <div className="flex justify-between">
              <span className="text-slate-400">Fixed Fee</span>
              <span className="font-semibold">₹{Number(loan.fixed_fee).toLocaleString()}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-400">Interest ({loan.interest_type || 'FIXED'})</span>
            <span className="font-semibold">
              ₹{schedule.interestAmount.toLocaleString()}
              {loan.interest_type && loan.interest_type !== 'FIXED'
                ? ` (${loan.interest_rate || 0}% ${
                    (loan.rate_period || 'MONTHLY') === 'MONTHLY' ? '/mo' : '/yr'
                  })`
                : ''}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Tenure</span>
            <span className="font-semibold">
              {schedule.months} {schedule.months === 1 ? 'Month' : 'Months'} (~₹
              {schedule.estimatedMonthly.toLocaleString()}/mo)
            </span>
          </div>
          <div className="border-t border-slate-700 pt-2.5 flex justify-between">
            <span className="text-slate-300 font-medium">Total Locked Payable</span>
            <span className="text-emerald-400 font-bold text-base">
              ₹{totalPayable.toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Due Date</span>
            <span className="font-semibold">{loan.due_date}</span>
          </div>
        </div>

        {loan.introducer_name && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs text-indigo-300">
            <Users className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>{loan.introducer_name}</strong> is tagged strictly as Introducer with{' '}
              <strong>zero financial liability</strong>.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
            {error}
          </div>
        )}

        {/* Action Area */}
        {!userId ? (
          <Link
            href="/login"
            className="block w-full text-center py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition"
          >
            Log In / Sign Up as Borrower to Accept
          </Link>
        ) : isLender ? (
          <div className="space-y-3">
            <p className="text-center text-xs text-amber-400">
              Logged in as Lender ({userEmail}). Send this link to {loan.borrower_name}, or switch
              accounts to test as Borrower.
            </p>
            <button
              onClick={handleCopy}
              className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 font-semibold text-sm flex items-center justify-center gap-2 transition"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              {copied ? 'Link Copied!' : 'Copy Invite Link'}
            </button>
            <button
              onClick={handleSwitchAccount}
              className="w-full py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 font-semibold text-xs flex items-center justify-center gap-2 transition"
            >
              <LogOut className="w-4 h-4" /> Sign Out & Switch to Borrower Account
            </button>
          </div>
        ) : loan.status === 'ACTIVE_LOCKED' ? (
          <Link
            href={`/loans/${loan.id}`}
            className="block w-full text-center py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition"
          >
            Already Locked — Open UPI Ledger →
          </Link>
        ) : (
          <button
            onClick={handleAccept}
            disabled={accepting}
            className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            <Lock className="w-4 h-4" />
            {accepting ? 'Locking Agreement...' : 'Accept & Permanently Lock Terms'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function AcceptLoanPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center">
          Loading Digital Handshake...
        </div>
      }
    >
      <AcceptLoanContent />
    </Suspense>
  );
}