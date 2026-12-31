export function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#2f7bff" />
      <path d="M9 20a5 5 0 0 1 1-9.9A6 6 0 0 1 21.5 12 4.5 4.5 0 0 1 22 21H9z" fill="#34d6ee" />
    </svg>
  );
}
export const Wordmark = () => <span className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight"><Logo /> UnifiedCloud</span>;
