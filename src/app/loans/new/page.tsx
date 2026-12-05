'use client';

import { useState, useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { calculateLoanSchedule, InterestType, RatePeriod } from '@/lib/loan-schedule';
import { ArrowLeft, ShieldCheck, Users, Calculator, Calendar } from 'lucide-react';

function addMonthsToIsoDate(monthsToAdd: number, baseDate = new Date()): string {
  const date = new Date(baseDate.getTime());
  date.setMonth(date.getMonth() + Math.max(1, monthsToAdd));
  return date.toISOString().split('T')[0];
}

function monthsBetweenDates(targetIsoDate: string): number | null {
  if (!targetIsoDate) return null;
  const now = new Date();
  const target = new Date(`${targetIsoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;

  const yearDiff = target.getFullYear() - now.getFullYear();
  const monthDiff = target.getMonth() - now.getMonth();
  const dayDiff = target.getDate() - now.getDate();

  let totalMonths = yearDiff * 12 + monthDiff + (dayDiff > 0 ? 1 : 0);
  if (totalMonths < 1) totalMonths = 1;
  return totalMonths;
}

export default function NewLoanPage() {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const router = useRouter();

  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerPhone, setBorrowerPhone] = useState('');
  const [introducerName, setIntroducerName] = useState('');
  const [principal, setPrincipal] = useState('');
  const [fixedFee, setFixedFee] = useState('0');

  const [interestType, setInterestType] = useState<InterestType>('SIMPLE');
  const [interestRate, setInterestRate] = useState('2');
  const [ratePeriod, setRatePeriod] = useState<RatePeriod>('MONTHLY');
  const [durationMonths, setDurationMonths] = useState('6');
  const [syncDueDateWithDuration, setSyncDueDateWithDuration] = useState(true);
  const [dueDate, setDueDate] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setSupabase(createClient());
  }, []);

  useEffect(() => {
    if (!syncDueDateWithDuration) return;
    const m = Math.max(1, Math.round(Number(durationMonths) || 1));
    setDueDate(addMonthsToIsoDate(m));
  }, [durationMonths, syncDueDateWithDuration]);

  function handleDueDateChange(newDate: string) {
    setDueDate(newDate);
    if (!syncDueDateWithDuration) {
      const diffMonths = monthsBetweenDates(newDate);
      if (diffMonths) {
        setDurationMonths(String(diffMonths));
      }
    }
  }

  const preview = calculateLoanSchedule({
    principal: Number(principal) || 0,
    fixedFee: Number(fixedFee) || 0,
    interestType,
    interestRate: interestType === 'FIXED' ? 0 : Number(interestRate) || 0,
    ratePeriod,
    durationMonths: Number(durationMonths) || 1,
  });

  async function handleCreateLoan(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const client = supabase ?? createClient();

      const {
        data: { user },
      } = await client.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }

      const cleanPhone = borrowerPhone.replace(/\D/g, '');
      if (cleanPhone.length < 10) {
        throw new Error('Please enter a valid 10-digit borrower phone number.');
      }

      const principalNum = Number(principal);
      if (!principalNum || principalNum <= 0) {
        throw new Error('Please enter a valid principal amount.');
      }

      const fixedFeeNum = Math.max(0, Number(fixedFee) || 0);
      const rateNum = interestType === 'FIXED' ? 0 : Math.max(0, Number(interestRate) || 0);
      const monthsNum = Math.max(1, Math.round(Number(durationMonths) || 1));
      const resolvedDueDate = dueDate || addMonthsToIsoDate(monthsNum);

      const { data, error: insertError } = await client
        .from('loans')
        .insert({
          lender_id: user.id,
          borrower_name: borrowerName.trim(),
          borrower_phone: cleanPhone,
          introducer_name: introducerName.trim() || null,
          principal_amount: principalNum,
          fixed_fee: fixedFeeNum,
          interest_type: interestType,
          interest_rate: rateNum,
          rate_period: ratePeriod,
          duration_months: monthsNum,
          due_date: resolvedDueDate,
          status: 'PENDING_OTP',
        })
        .select('id')
        .single();

      if (insertError) throw insertError;

      await client.from('audit_logs').insert({
        loan_id: data.id,
        actor_id: user.id,
        action: 'LOAN_CREATED',
        details: {
          principal_amount: principalNum,
          fixed_fee: fixedFeeNum,
          interest_type: interestType,
          interest_rate: rateNum,
          rate_period: ratePeriod,
          duration_months: monthsNum,
          total_payable: preview.totalPayable,
          due_date: resolvedDueDate,
        },
      });

      router.push(`/accept/${data.id}`);
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Failed to create loan';
      setError(msg);
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-xl mx-auto">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white mb-6"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Dashboard
        </Link>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 md:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
            <div>
              <h1 className="text-2xl font-bold">Create Digital Handshake</h1>
              <p className="text-xs text-slate-400">
                Set principal, interest, and tenure upfront. Terms lock permanently once accepted.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
              {error}
            </div>
          )}

          <form onSubmit={handleCreateLoan} className="space-y-5">
            {/* Borrower Info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Borrower Name</label>
                <input
                  type="text"
                  required
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  placeholder="Friend's name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Borrower Phone</label>
                <input
                  type="tel"
                  required
                  value={borrowerPhone}
                  onChange={(e) => setBorrowerPhone(e.target.value)}
                  placeholder="10-digit number"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            {/* Introducer */}
            <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30">
              <label className="block text-xs font-medium text-indigo-300 mb-1.5 flex items-center gap-1.5">
                <Users className="w-4 h-4" /> Introducer / Middleman Name (Optional)
              </label>
              <input
                type="text"
                value={introducerName}
                onChange={(e) => setIntroducerName(e.target.value)}
                placeholder="Who introduced you? (Zero financial liability)"
                className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-indigo-500/30 text-sm focus:outline-none focus:border-emerald-400"
              />
            </div>

            {/* Principal & Extra Fixed Fee */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Principal Amount (₹)</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={principal}
                  onChange={(e) => setPrincipal(e.target.value)}
                  placeholder="e.g. 25000"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Fixed / Processing Fee (₹) — 0 for none
                </label>
                <input
                  type="number"
                  min="0"
                  value={fixedFee}
                  onChange={(e) => setFixedFee(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            {/* Interest Type Selector */}
            <div className="space-y-3 p-4 rounded-xl bg-slate-800/50 border border-slate-700/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Calculator className="w-4 h-4 text-emerald-400" /> Interest Calculation Mode
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'SIMPLE', label: 'Simple Interest' },
                    { id: 'COMPOUND', label: 'Compound' },
                    { id: 'FIXED', label: 'No Interest / Fixed' },
                  ] as const
                ).map((mode) => (
                  <button
                    type="button"
                    key={mode.id}
                    onClick={() => setInterestType(mode.id)}
                    className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition ${
                      interestType === mode.id
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {interestType !== 'FIXED' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Interest Rate (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={interestRate}
                      onChange={(e) => setInterestRate(e.target.value)}
                      placeholder="e.g. 2"
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Rate Basis</label>
                    <select
                      value={ratePeriod}
                      onChange={(e) => setRatePeriod(e.target.value as RatePeriod)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                    >
                      <option value="MONTHLY">Per Month (% / mo)</option>
                      <option value="YEARLY">Per Year (% / yr)</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Duration in Months + Quick Presets */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tenure (Months)</label>
                  <input
                    type="number"
                    min="1"
                    max="360"
                    required
                    value={durationMonths}
                    onChange={(e) => setDurationMonths(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[
                      { label: '3M', m: 3 },
                      { label: '6M', m: 6 },
                      { label: '1 Yr (12M)', m: 12 },
                      { label: '2 Yrs (24M)', m: 24 },
                    ].map((preset) => (
                      <button
                        type="button"
                        key={preset.m}
                        onClick={() => setDurationMonths(String(preset.m))}
                        className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-emerald-400" /> Repayment Due Date
                  </label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => handleDueDateChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm focus:outline-none focus:border-emerald-400"
                  />
                  <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncDueDateWithDuration}
                      onChange={(e) => setSyncDueDateWithDuration(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                    />
                    Auto-set due date from tenure months
                  </label>
                </div>
              </div>
            </div>

            {/* Live Calculation Summary Box */}
            <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Tenure Duration</span>
                <span className="text-slate-200 font-semibold">
                  {preview.months} {preview.months === 1 ? 'Month' : 'Months'} ({preview.years}{' '}
                  {preview.years === 1 ? 'Year' : 'Years'})
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Calculated Interest</span>
                <span className="text-slate-200 font-semibold">
                  ₹{preview.interestAmount.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Est. Monthly Pace ({preview.months} mos)</span>
                <span className="text-amber-400 font-semibold">
                  ₹{preview.estimatedMonthly.toLocaleString()} / mo
                </span>
              </div>
              <div className="border-t border-slate-800 pt-2.5 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-200">
                  Total Payable on Due Date
                </span>
                <span className="text-lg font-bold text-emerald-400">
                  ₹{preview.totalPayable.toLocaleString()}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition disabled:opacity-50"
            >
              {loading ? 'Creating Agreement...' : 'Create & Generate Invite Link'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}