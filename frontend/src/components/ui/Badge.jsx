import React from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  PackageCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import { cn } from '../../utils/cn';

const STYLE_MAP = {
  Critical: {
    cls: 'bg-red-50 text-[#B91C1C] border-red-200',
    Icon: AlertOctagon,
  },
  Expired: {
    cls: 'bg-red-50 text-[#B91C1C] border-red-200',
    Icon: XCircle,
  },
  Stockout: {
    cls: 'bg-red-50 text-[#B91C1C] border-red-200',
    Icon: AlertOctagon,
  },
  Immediate: {
    cls: 'bg-red-50 text-[#B91C1C] border-red-200',
    Icon: AlertOctagon,
  },
  High: {
    cls: 'bg-amber-50 text-[#B45309] border-amber-200',
    Icon: AlertTriangle,
  },
  Warning: {
    cls: 'bg-amber-50 text-[#B45309] border-amber-200',
    Icon: AlertTriangle,
  },
  'Low Stock': {
    cls: 'bg-amber-50 text-[#B45309] border-amber-200',
    Icon: AlertTriangle,
  },
  Urgent: {
    cls: 'bg-amber-50 text-[#B45309] border-amber-200',
    Icon: AlertTriangle,
  },
  Moderate: {
    cls: 'bg-blue-50 text-[#2563EB] border-blue-200',
    Icon: Clock,
  },
  Monitor: {
    cls: 'bg-blue-50 text-[#2563EB] border-blue-200',
    Icon: Info,
  },
  Planned: {
    cls: 'bg-blue-50 text-[#2563EB] border-blue-200',
    Icon: Clock,
  },
  Low: {
    cls: 'bg-emerald-50 text-[#047857] border-emerald-200',
    Icon: CheckCircle2,
  },
  Healthy: {
    cls: 'bg-emerald-50 text-[#047857] border-emerald-200',
    Icon: CheckCircle2,
  },
  Surplus: {
    cls: 'bg-teal-50 text-[#0F766E] border-teal-200',
    Icon: PackageCheck,
  },
  proposed: {
    cls: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
    Icon: Info,
    text: 'Proposed',
  },
  approved_reserved: {
    cls: 'bg-amber-50 text-[#B45309] border-amber-200',
    Icon: Clock,
    text: 'Approved & Reserved',
  },
  in_transit: {
    cls: 'bg-teal-50 text-[#0F766E] border-teal-200',
    Icon: Truck,
    text: 'In Transit',
  },
  completed: {
    cls: 'bg-emerald-50 text-[#047857] border-emerald-200',
    Icon: CheckCircle2,
    text: 'Completed',
  },
  rejected: {
    cls: 'bg-slate-100 text-[#475569] border-slate-200',
    Icon: XCircle,
    text: 'Rejected',
  },
  cancelled: {
    cls: 'bg-slate-100 text-[#475569] border-slate-200',
    Icon: XCircle,
    text: 'Cancelled',
  },
  confirmed: {
    cls: 'bg-emerald-50 text-[#047857] border-emerald-200',
    Icon: CheckCircle2,
    text: 'Confirmed',
  },
  delayed: {
    cls: 'bg-red-50 text-[#B91C1C] border-red-200',
    Icon: AlertTriangle,
    text: 'Delayed',
  },
  delivered: {
    cls: 'bg-teal-50 text-[#0F766E] border-teal-200',
    Icon: PackageCheck,
    text: 'Delivered',
  },
  recommended: {
    cls: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
    Icon: Clock,
    text: 'Recommended',
  },
};

export function StatusBadge({ status, className }) {
  const cfg = STYLE_MAP[status] || {
    cls: 'bg-slate-100 text-[#475569] border-slate-200',
    Icon: Info,
  };
  const Icon = cfg.Icon;
  const label = cfg.text || status;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        cfg.cls,
        className
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
