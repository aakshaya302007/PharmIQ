export function formatINR(value, decimals = 0) {
  const num = Number(value || 0);
  if (Number.isNaN(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function formatINRPrecise(value) {
  const num = Number(value || 0);
  if (Number.isNaN(num)) return '₹0';
  const hasFraction = Math.abs(num - Math.round(num)) >= 0.01;
  return formatINR(num, hasFraction ? 2 : 0);
}

export function formatShortTime(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
