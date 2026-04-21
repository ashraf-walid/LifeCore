import Link from 'next/link';

export default function Home() {
  return (
    <div className="flex flex-col flex-1 items-center justify-center bg-zinc-50 font-sans dark:bg-zinc-500">
      <h1 className="max-w-xs text-3xl font-semibold leading-10 tracking-tight text-black dark:text-zinc-50">
        تنظيم الحياة
      </h1>
      <Link href="/notes" className="text-blue-500 mt-4">
        Notes
      </Link>
    </div>
  );
}
