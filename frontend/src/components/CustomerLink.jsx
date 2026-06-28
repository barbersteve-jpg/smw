import { Link } from "react-router-dom";

/**
 * Renders a customer name (or business name) as a link to their profile.
 * Falls back to a plain span when no `id` is provided (e.g. legacy rows
 * without a `customer_id` association).
 */
export default function CustomerLink({
  id,
  name,
  businessName,
  className = "",
  testid,
  showBusinessFirst = true,
  onClick,
  children,
}) {
  const label = children || (showBusinessFirst && businessName) || name || businessName || "—";
  if (!id) {
    return <span className={className} data-testid={testid}>{label}</span>;
  }
  return (
    <Link
      to={`/dashboard/customers/${id}`}
      className={`${className} hover:underline decoration-firefox-orange/60 underline-offset-2`}
      data-testid={testid}
      onClick={(e) => { e.stopPropagation(); onClick && onClick(e); }}
    >
      {label}
    </Link>
  );
}
