'use client';

import { useEffect, useState, Suspense } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { calculateLoanSchedule, InterestType, RatePeriod } from '@/lib/loan-schedule';
import { ShieldCheck, Plus, Lock, Clock, CheckCircle2, Users } from 'lucide-react';

interface LoanItem {
  id: string;
  lender_id: string;
  borrower_id: string | null;
  borrower_name: string;
  introducer_name: string | null;
  principal_amount: number;
  fixed_fee: number;
  interest_type?: InterestType | null;
  interest_rate?: number | null;
  rate_period?: RatePeriod | null;
  duration_months?: number | null;
  due_date: string;
  status: string;
}

function DashboardContent() {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const router = useRouter();

  const [userId, setUserId] = useState<string | null>(null);
  const [loans, setLoans] = useState<LoanItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setSupabase(createClient());
  }, []);

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      const client = supabase ?? createClient();
      const {
        data: { user },
      } = await client.auth.getUser();

      if (!active) return;

      if (!user) {
        router.push('/login');
        return;
      }

      setUserId(user.id);

      const { data } = await client
        .from('loans')
        .select('*')
        .or(`lender_id.eq.${user.id},borrower_id.eq.${user.id}`)
        .order('created_at', { ascending: false });

      if (!active) return;

      setLoans(data || []);
      setLoading(false);
    }

    loadDashboard();

    return () => {
      active = false;
    };
  }, [router, supabase]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center">
        Loading FairLoan...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <header className="flex items-center justify-between mb-8 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
            <span className="text-xl font-bold">FairLoan</span>
          </div>
          <Link
            href="/loans/new"
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition"
          >
            <Plus className="w-4 h-4" /> New Loan
          </Link>
        </header>

        {/* Loans List */}
        <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wider mb-4">
          Your Agreements ({loans.length})
        </h2>

        {loans.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
            <p className="text-slate-400 text-sm mb-4">
              No active loans yet. Create a locked Digital Handshake before sending money.
            </p>
            <Link
              href="/loans/new"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-400 text-sm font-medium"
            >
              <Plus className="w-4 h-4" /> Create First Loan
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {loans.map((loan) => {
              const isLender = loan.lender_id === userId;
              const schedule = calculateLoanSchedule({
                principal: Number(loan.principal_amount),
                fixedFee: Number(loan.fixed_fee || 0),
                interestType: loan.interest_type || 'FIXED',
                interestRate: Number(loan.interest_rate || 0),
                ratePeriod: loan.rate_period || 'MONTHLY',
                durationMonths: Number(loan.duration_months || 1),
              });
              const total = schedule.totalPayable;

              return (
                <div
                  key={loan.id}
                  className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-medium">
                        {isLender ? 'You Lent' : 'You Borrowed'}
                      </span>
                      <h3 className="text-lg font-bold mt-1">
                        ₹{total.toLocaleString('en-IN')}{' '}
                        <span className="text-sm font-normal text-slate-400">
                          — {loan.borrower_name}
                        </span>
                      </h3>
                    </div>

                    {loan.status === 'PENDING_OTP' && (
                      <span className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        <Clock className="w-3.5 h-3.5" /> Waiting Acceptance
                      </span>
                    )}
                    {loan.status === 'ACTIVE_LOCKED' && (
                      <span className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        <Lock className="w-3.5 h-3.5" /> Locked
                      </span>
                    )}
                    {loan.status === 'SETTLED' && (
                      <span className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Settled
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-4 text-xs text-slate-400">
                    <span>Principal: ₹{Number(loan.principal_amount).toLocaleString('en-IN')}</span>
                    {schedule.interestAmount > 0 && (
                      <span>Interest: ₹{schedule.interestAmount.toLocaleString('en-IN')}</span>
                    )}
                    {Number(loan.fixed_fee || 0) > 0 && (
                      <span>Fixed Fee: ₹{Number(loan.fixed_fee).toLocaleString('en-IN')}</span>
                    )}
                    <span>Tenure: {schedule.months} mos</span>
                    <span>Due: {loan.due_date}</span>
                    {loan.introducer_name && (
                      <span className="flex items-center gap-1 text-indigo-400">
                        <Users className="w-3.5 h-3.5" /> Introducer: {loan.introducer_name} (No
                        Liability)
                      </span>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                    {loan.status === 'PENDING_OTP' ? (
                      <Link
                        href={`/accept/${loan.id}`}
                        className="text-xs text-amber-400 hover:underline font-medium"
                      >
                        Share Invite Link: /accept/{loan.id} →
                      </Link>
                    ) : (
                      <Link
                        href={`/loans/${loan.id}`}
                        className="text-xs text-emerald-400 hover:underline font-medium"
                      >
                        Open UPI Ledger & Receipts →
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center">
          Loading FairLoan...
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}