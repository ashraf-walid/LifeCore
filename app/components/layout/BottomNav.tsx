// components/layout/BottomNav.tsx

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const items = [
  { href: '/', label: 'الرئيسية' },
  { href: '/notes', label: 'الملاحظات' },
  { href: '/people', label: 'الأشخاص' },
  { href: '/links', label: 'الروابط' },
  { href: '/settings', label: 'الإعدادات' },
];

export default function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-0 right-0 border-t border-[#334155] bg-[#1e293b]">
      <div className="grid grid-cols-5 text-center text-sm">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`p-3 ${
              pathname === item.href
                ? 'text-blue-400'
                : 'text-[#94a3b8]'
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}