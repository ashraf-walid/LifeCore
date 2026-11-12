// components/layout/BottomNav.tsx

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type NavItem = {
    href: string;
    label: string;
    icon: (active: boolean) => React.ReactNode;
};

const icons = {
    settings: (active: boolean) => (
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
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
    ),
    links: (active: boolean) => (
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
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
    ),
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
    suppliers: (active: boolean) => (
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
            <path d="M3 9h18" />
            <path d="M3 15h18" />
            <path d="M8 3v18" />
            <path d="M3 3h18v18H3z" />
        </svg>
    ),
    more: (active: boolean) => (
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
            <circle cx="5" cy="12" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="19" cy="12" r="1.6" />
        </svg>
    ),
};

// The four primary destinations, in display order (right → left in RTL).
const PRIMARY: NavItem[] = [
    { href: "/", label: "الرئيسية", icon: icons.home },
    { href: "/finance", label: "المالية", icon: icons.finance },
    { href: "/people", label: "الأشخاص", icon: icons.people },
    { href: "/missions", label: "المهام", icon: icons.missions },
];

// The remaining destinations, revealed from the "المزيد" overflow menu.
const MORE: NavItem[] = [
    { href: "/suppliers", label: "الموردون", icon: icons.suppliers },
    { href: "/links", label: "الروابط", icon: icons.links },
    { href: "/settings", label: "الإعدادات", icon: icons.settings },
];

export default function BottomNav() {
    const pathname = usePathname();
    const [moreOpen, setMoreOpen] = useState(false);
    const navRef = useRef<HTMLElement>(null);

    const moreActive = MORE.some((item) => item.href === pathname);

    // Close the overflow menu on any pointer-down outside the nav.
    useEffect(() => {
        if (!moreOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            if (navRef.current && !navRef.current.contains(e.target as Node)) {
                setMoreOpen(false);
            }
        };
        document.addEventListener("pointerdown", onPointerDown);
        return () => document.removeEventListener("pointerdown", onPointerDown);
    }, [moreOpen]);

    return (
        <nav
            ref={navRef}
            className="fixed inset-x-4 mx-auto max-w-md rounded-full bg-surface/95 backdrop-blur border border-border shadow-lg p-1.5 flex items-center z-[90]"
            style={{ bottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
        >
            {PRIMARY.map((item) => {
                const active = pathname === item.href;
                return (
                    <Link
                        key={item.href}
                        href={item.href}
                        className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[52px] rounded-full transition-all duration-200 active:scale-95 ${
                            active ? "bg-primary/10 text-primary" : "text-text-muted"
                        }`}
                    >
                        {item.icon(active)}
                        <span className="text-[11px] font-bold leading-none">{item.label}</span>
                    </Link>
                );
            })}

            {/* Overflow trigger — anchored at the capsule's left edge (RTL) */}
            <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                aria-label="المزيد"
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[52px] rounded-full transition-all duration-200 active:scale-95 ${
                    moreActive || moreOpen ? "bg-primary/10 text-primary" : "text-text-muted"
                }`}
            >
                {icons.more(moreActive || moreOpen)}
                <span className="text-[11px] font-bold leading-none">المزيد</span>
            </button>

            {moreOpen && (
                <div
                    role="menu"
                    className="absolute bottom-full mb-2 left-0 w-56 bg-surface border border-border rounded-2xl shadow-lg overflow-hidden"
                >
                    {MORE.map((item) => {
                        const active = pathname === item.href;
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                role="menuitem"
                                onClick={() => setMoreOpen(false)}
                                className={`flex items-center gap-3 px-4 min-h-[48px] text-sm font-bold transition-colors ${
                                    active ? "bg-primary/10 text-primary" : "text-text hover:bg-bg"
                                }`}
                            >
                                {item.icon(active)}
                                <span>{item.label}</span>
                            </Link>
                        );
                    })}
                </div>
            )}
        </nav>
    );
}
