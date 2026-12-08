import Link from "next/link";
import { Button } from "@/components/ui/button";

export function PublicHeader() {
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
      <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">S</span>
        Sqwer
      </Link>
      <nav className="flex items-center gap-4">
        <Link href="/tools" className="hidden text-sm font-medium text-slate-600 hover:text-slate-900 sm:inline">
          Free tools
        </Link>
        <Link href="/pricing" className="hidden text-sm font-medium text-slate-600 hover:text-slate-900 sm:inline">
          Pricing
        </Link>
        <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-slate-900">
          Log In
        </Link>
        <Link href="/signup">
          <Button size="sm">Get Started</Button>
        </Link>
      </nav>
    </header>
  );
}
