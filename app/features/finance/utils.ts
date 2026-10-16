// features/finance/utils.ts
// Helper utilities for the Finance module

import { TransactionType, WalletType } from "./client-types";

export function formatMoney(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || isNaN(amount)) return "0 ج.م";
  return (
    new Intl.NumberFormat("ar-EG", {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    }).format(amount) + " ج.م"
  );
}

export function formatNumber(val: number | undefined | null): string {
  if (val === undefined || val === null || isNaN(val)) return "0";
  return new Intl.NumberFormat("ar-EG", {
    maximumFractionDigits: 3,
  }).format(val);
}

export const TRANSACTION_TYPE_CONFIG: Record<
  TransactionType,
  {
    label: string;
    icon: string;
    textColor: string;
    bgColor: string;
    badgeClass: string; 
    sign: "+" | "-" | "⇄" | "⚖️";
  }
> = {
  deposit: {
    label: "إيداع",
    icon: "💰",
    textColor: "text-emerald-500",
    bgColor: "bg-emerald-500/10",
    badgeClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
    sign: "+",
  },
  income: {
    label: "دخل",
    icon: "💼",
    textColor: "text-green-500",
    bgColor: "bg-green-500/10",
    badgeClass: "bg-green-500/15 text-green-600 dark:text-green-400 border border-green-500/20",
    sign: "+",
  },
  withdrawal: {
    label: "سحب",
    icon: "🏧",
    textColor: "text-rose-500",
    bgColor: "bg-rose-500/10",
    badgeClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20",
    sign: "-",
  },
  expense: {
    label: "مصروف",
    icon: "💸",
    textColor: "text-rose-500",
    bgColor: "bg-rose-500/10",
    badgeClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20",
    sign: "-",
  },
  transfer: {
    label: "تحويل",
    icon: "🔁",
    textColor: "text-sky-500",
    bgColor: "bg-sky-500/10",
    badgeClass: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/20",
    sign: "⇄",
  },
  purchase: {
    label: "شراء أصل",
    icon: "📦",
    textColor: "text-amber-500",
    bgColor: "bg-amber-500/10",
    badgeClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/20",
    sign: "-",
  },
  sale: {
    label: "بيع نقدي",
    icon: "🏷️",
    textColor: "text-emerald-500",
    bgColor: "bg-emerald-500/10",
    badgeClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
    sign: "+",
  },
  credit_sale: {
    label: "بيع آجل / تقسيط",
    icon: "📋",
    textColor: "text-indigo-500",
    bgColor: "bg-indigo-500/10",
    badgeClass: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20",
    sign: "⚖️",
  },
  lending: {
    label: "إقراض (لك)",
    icon: "🤝",
    textColor: "text-violet-500",
    bgColor: "bg-violet-500/10",
    badgeClass: "bg-violet-500/15 text-violet-600 dark:text-violet-400 border border-violet-500/20",
    sign: "-",
  },
  borrowing: {
    label: "اقتراض (عليك)",
    icon: "📥",
    textColor: "text-orange-500",
    bgColor: "bg-orange-500/10",
    badgeClass: "bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/20",
    sign: "+",
  },
  collection: {
    label: "تحصيل دَين",
    icon: "🧾",
    textColor: "text-emerald-500",
    bgColor: "bg-emerald-500/10",
    badgeClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
    sign: "+",
  },
  repayment: {
    label: "سداد قرض",
    icon: "💳",
    textColor: "text-rose-500",
    bgColor: "bg-rose-500/10",
    badgeClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20",
    sign: "-",
  },
  sale_return: {
    label: "مرتجع بيع",
    icon: "↩️",
    textColor: "text-orange-500",
    bgColor: "bg-orange-500/10",
    badgeClass: "bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/20",
    sign: "-",
  },
  purchase_return: {
    label: "مرتجع شراء",
    icon: "↪️",
    textColor: "text-amber-500",
    bgColor: "bg-amber-500/10",
    badgeClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/20",
    sign: "+",
  },
  write_off: {
    label: "إعدام دَين",
    icon: "🗑️",
    textColor: "text-slate-500",
    bgColor: "bg-slate-500/10",
    badgeClass: "bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/20",
    sign: "⚖️",
  },
};

export const WALLET_TYPE_CONFIG: Record<
  WalletType,
  { label: string; icon: string }
> = {
  cash: { label: "نقدي / كاش", icon: "💵" },
  bank: { label: "حساب بنكي", icon: "🏦" },
  digital: { label: "محفظة رقمية", icon: "📱" },
};
