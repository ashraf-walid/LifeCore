// components/layout/BottomNav.tsx

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type NavItem = {
    href: string;
    label: string;
    icon: (active: boolean) => React.ReactNode;
};

const icons = {
    home: (active: boolean) => (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={active ? 2.2 : 1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-[22px] h-[22px]"
        >
            <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
    ),
    finance: (active: boolean) => (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={active ? 2.2 : 1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-[22px] h-[22px]"
        >
            <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
            <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
            <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
        </svg>
    ),
    people: (active: boolean) => (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={active ? 2.2 : 1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-[22px] h-[22px]"
        >
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
    ),
    missions: (active: boolean) => (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={active ? 2.2 : 1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-[22px] h-[22px]"
        >
            <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" />
            <path d="m9 12 2 2 4-4" />
        </svg>
    ),
};

// The four primary destinations, in display order (right → left in RTL).
const PRIMARY: NavItem[] = [
    { href: "/finance", label: "المالية", icon: icons.finance },
    { href: "/", label: "الرئيسية", icon: icons.home },
    { href: "/people", label: "الأشخاص", icon: icons.people },
];

export default function BottomNav() {
    const pathname = usePathname();

    return (
        <nav
            className="fixed inset-x-8 mx-auto max-w-sm rounded-full bg-surface/95 backdrop-blur border border-border shadow-lg p-1.5 flex items-center z-[90]"
            style={{ bottom: "calc(0.25rem + env(safe-area-inset-bottom))" }}
        >
            {PRIMARY.map((item) => {
                const active = pathname === item.href;
                return (
                    <Link
                        key={item.href}
                        href={item.href}
                        className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[52px] rounded-full transition-all duration-200 active:scale-95 ${active ? "bg-primary/10 text-primary" : "text-text-muted"
                            }`}
                    >
                        {item.icon(active)}
                        <span className="text-[11px] font-bold leading-none">{item.label}</span>
                    </Link>
                );
            })}
        </nav>
    );
}
