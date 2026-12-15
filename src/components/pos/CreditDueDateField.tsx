'use client';

interface CreditDueDateFieldProps {
    value: string;
    onChange: (nextDate: string) => void;
    label?: string;
    presets?: number[];
}

const DEFAULT_PRESETS = [7, 15, 30, 60, 90, 120];

export function addDaysFromTodayLocal(days: number): string {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getDaysFromToday(dateStr: string): number | null {
    if (!dateStr) return null;
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export default function CreditDueDateField({
    value,
    onChange,
    label = '📅 ครบกำหนด:',
    presets = DEFAULT_PRESETS,
}: CreditDueDateFieldProps) {
    const diffDays = getDaysFromToday(value);

    return (
        <div className="space-y-1.5 rounded-lg bg-amber-50/50 border border-amber-100 p-2">
            <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-gray-600 shrink-0">{label}</label>
                <input
                    type="date"
                    value={value}
                    onChange={e => onChange(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-800 outline-none focus:ring-2 focus:ring-amber-400"
                />
                {diffDays !== null && (
                    <span className="text-[11px] font-medium text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-md shrink-0">
                        {diffDays === 0 ? 'วันนี้' : diffDays > 0 ? `อีก ${diffDays} วัน` : `ย้อนหลัง ${Math.abs(diffDays)} วัน`}
                    </span>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-gray-400 mr-0.5">ทางลัด:</span>
                {presets.map(days => {
                    const targetDate = addDaysFromTodayLocal(days);
                    const isActive = value === targetDate;
                    return (
                        <button
                            key={days}
                            type="button"
                            onClick={() => onChange(targetDate)}
                            className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-all cursor-pointer ${
                                isActive
                                    ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                                    : 'bg-white text-amber-700 border-amber-200 hover:bg-amber-100/70'
                            }`}
                        >
                            +{days} วัน
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
