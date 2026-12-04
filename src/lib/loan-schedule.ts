export type InterestType = 'FIXED' | 'SIMPLE' | 'COMPOUND';
export type RatePeriod = 'MONTHLY' | 'YEARLY';

export function calculateLoanSchedule(params: {
  principal: number;
  fixedFee: number;
  interestType: InterestType;
  interestRate: number;
  ratePeriod: RatePeriod;
  durationMonths: number;
}) {
  const principal = Math.max(0, Number(params.principal) || 0);
  const fixedFee = Math.max(0, Number(params.fixedFee) || 0);
  const rate = Math.max(0, Number(params.interestRate) || 0);
  const months = Math.max(1, Math.round(Number(params.durationMonths) || 1));
  const years = months / 12;

  const monthlyRateDecimal =
    params.ratePeriod === 'MONTHLY' ? rate / 100 : rate / 100 / 12;
  const effectiveYears = params.ratePeriod === 'YEARLY' ? years : months / 12;

  let interestAmount = 0;

  if (params.interestType === 'SIMPLE') {
    if (params.ratePeriod === 'MONTHLY') {
      interestAmount = principal * monthlyRateDecimal * months;
    } else {
      interestAmount = principal * (rate / 100) * effectiveYears;
    }
  } else if (params.interestType === 'COMPOUND') {
    const compoundedTotal = principal * Math.pow(1 + monthlyRateDecimal, months);
    interestAmount = Math.max(0, compoundedTotal - principal);
  }

  const roundedInterest = Math.round(interestAmount);
  const totalPayable = Math.round(principal + fixedFee + roundedInterest);
  const estimatedMonthly = Math.round(totalPayable / months);

  return {
    months,
    years: Number(years.toFixed(2)),
    interestAmount: roundedInterest,
    totalPayable,
    estimatedMonthly,
  };
}
