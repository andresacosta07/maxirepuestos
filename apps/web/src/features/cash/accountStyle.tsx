import type { ReactNode } from 'react';
import { BagIcon, BankIcon, CashIcon, PhoneIcon } from '../../components/Icons';

export interface AccountLook {
  icon: ReactNode;
  /** Colours of the account's chip/card (they work in light and dark mode). */
  chip: string;
  /** A thin coloured edge for rows and cards. */
  edge: string;
  /** El color sólido de la cuenta (barras y puntos de las gráficas), el mismo del borde. */
  fill: string;
}

const LOOKS = {
  // Efectivo: green, with bills.
  cash: { chip: 'bg-[#16a34a1f] text-[#15803d] dark:text-[#4ade80]', edge: 'border-l-[#16a34a]', fill: '#16a34a' },
  // Mercado Libre: its yellow.
  marketplace: { chip: 'bg-[#ffe6004d] text-[#7a6500] dark:bg-[#ffe60026] dark:text-[#ffe600]', edge: 'border-l-[#f5d300]', fill: '#f5d300' },
  // Nequi: its magenta.
  nequi: { chip: 'bg-[#da00811a] text-[#b0006a] dark:text-[#ff5cb8]', edge: 'border-l-[#da0081]', fill: '#da0081' },
  // Bank accounts: blue.
  bank: { chip: 'bg-accent-soft text-accent', edge: 'border-l-[var(--color-accent)]', fill: 'var(--color-accent)' },
} as const;

/** The colour and icon of an account, recognised by its type and name (Efectivo, Mercado Libre, Nequi…, the rest are bank accounts). */
export function accountLook(account: { name: string; kind: string }): AccountLook {
  const name = account.name.toLowerCase();
  if (account.kind === 'CASH') return { icon: <CashIcon size={20} />, ...LOOKS.cash };
  if (name.includes('mercado')) return { icon: <BagIcon size={20} />, ...LOOKS.marketplace };
  if (name.includes('nequi') || name.includes('daviplata')) return { icon: <PhoneIcon size={20} />, ...LOOKS.nequi };
  return { icon: <BankIcon size={20} />, ...LOOKS.bank };
}
