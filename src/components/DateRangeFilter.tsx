'use client';

import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

interface DateRangeFilterProps {
    defaultFrom?: string;
    defaultTo?: string;
}

function getDaysAgoStr(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
}

export default function DateRangeFilter({ defaultFrom = '', defaultTo = '' }: DateRangeFilterProps = {}) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const [isPending, startTransition] = useTransition();

    const isAllParam = searchParams.get('all') === '1';
    const resolvedFrom = isAllParam ? '' : (searchParams.get('from') ?? defaultFrom);
    const resolvedTo = isAllParam ? '' : (searchParams.get('to') ?? defaultTo);

    const [from, setFrom] = useState(resolvedFrom);
    const [to, setTo] = useState(resolvedTo);

    useEffect(() => {
        setFrom(resolvedFrom);
        setTo(resolvedTo);
    }, [resolvedFrom, resolvedTo]);

    const navigate = (f: string, t: string, markAll = false) => {
        const params = new URLSearchParams();
        searchParams.forEach((v, k) => {
            if (k !== 'from' && k !== 'to' && k !== 'page' && k !== 'all') params.set(k, v);
        });
        if (markAll || (!f && !t)) {
            params.set('all', '1');
        } else {
            if (f) params.set('from', f);
            if (t) params.set('to', t);
        }
        startTransition(() => router.push(`${pathname}?${params}`));
    };

    // Auto-apply when date changes
    const handleFromChange = (value: string) => {
        setFrom(value);
        navigate(value, to);
    };

    const handleToChange = (value: string) => {
        setTo(value);
        navigate(from, value);
    };

    const setQuick = (days: number) => {
        const f = getDaysAgoStr(days);
        const t = new Date().toISOString().slice(0, 10);
        setFrom(f);
        setTo(t);
        navigate(f, t);
    };

    const showAll = () => {
        setFrom('');
        setTo('');
        navigate('', '', true);
    };

    const todayStr = new Date().toISOString().slice(0, 10);
    const isAllActive = isAllParam || (!from && !to);
    const isPresetActive = (days: number) =>
        !isAllActive && from === getDaysAgoStr(days) && (!to || to === todayStr);

    return (
        <div className="flex flex-wrap items-end gap-2 ml-auto">
            <div>
                <label className="text-xs text-gray-500 mb-1 block">จากวันที่</label>
                <input
                    type="date"
                    value={from}
                    onChange={e => handleFromChange(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                />
            </div>
            <div>
                <label className="text-xs text-gray-500 mb-1 block">ถึงวันที่</label>
                <input
                    type="date"
                    value={to}
                    onChange={e => handleToChange(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                />
            </div>
            {isPending && <span className="text-xs text-gray-400 self-center">🔄</span>}
            <div className="flex gap-1">
                {[{ l: '7 วัน', d: 7 }, { l: '30 วัน', d: 30 }, { l: '90 วัน', d: 90 }].map(o => (
                    <button
                        key={o.d}
                        type="button"
                        onClick={() => setQuick(o.d)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            isPresetActive(o.d)
                                ? 'bg-emerald-500 text-white shadow-sm'
                                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                        }`}
                    >
                        {o.l}
                    </button>
                ))}
                <button
                    type="button"
                    onClick={showAll}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        isAllActive
                            ? 'bg-emerald-500 text-white shadow-sm'
                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                >
                    ทั้งหมด
                </button>
            </div>
        </div>
    );
}
