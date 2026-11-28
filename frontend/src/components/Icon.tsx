export type IconName =
  | "wave"
  | "arrow"
  | "lock"
  | "eye"
  | "eye-off"
  | "back"
  | "check"
  | "mail"
  | "device"
  | "logout"
  | "document"
  | "shield";
const paths: Record<IconName, React.ReactNode> = {
  wave: <path d="M4 10v4m4-8v12m4-15v18m4-15v12m4-8v4" />,
  arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="3" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "eye-off": (
    <>
      <path d="m3 3 18 18M10.6 5.1 12 5c6.5 0 10 7 10 7a19 19 0 0 1-3 3.7M6.2 6.2A22 22 0 0 0 2 12s3.5 7 10 7a13 13 0 0 0 5.8-1.8M10 10a3 3 0 0 0 4 4" />
    </>
  ),
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  check: <path d="m5 12 4 4L19 6" />,
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
  device: (
    <>
      <rect x="3" y="3" width="18" height="13" rx="2" />
      <path d="M8 21h8m-4-5v5" />
    </>
  ),
  logout: (
    <>
      <path d="M9 4H5v16h4m5-4 4-4-4-4m-5 4h12" />
    </>
  ),
  document: (
    <>
      <path d="M14 3H6v18h12V7Zm0 0v5h4M9 12h6m-6 4h6" />
    </>
  ),
  shield: (
    <>
      <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
};
export function Icon({
  name,
  className = "",
}: {
  name: IconName;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand" aria-label="Dictum AI">
      <span className="brand-mark">
        <Icon name="wave" />
      </span>
      <span>
        dictum<span className="brand-ai">AI</span>
      </span>
    </div>
  );
}
