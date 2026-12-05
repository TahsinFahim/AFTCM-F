type LoaderProps = {
  label: string;
  variant?: 'inline' | 'section' | 'screen';
};

export default function Loader({ label, variant = 'section' }: LoaderProps) {
  return <span className={`loader loader--${variant}`} role="status">
    <span className="loader-ring" aria-hidden="true" />
    <span>{label}</span>
  </span>;
}
