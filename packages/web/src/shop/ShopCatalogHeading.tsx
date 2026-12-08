import type { ReactNode } from 'react';

export function ShopCatalogHeading({
  label,
  count,
  balance,
}: {
  label: string;
  count?: number;
  balance?: ReactNode;
}): JSX.Element {
  return (
    <div className="inventory-catalog-summary">
      <h2 className="section-label" style={{ margin: 0 }}>
        {label}{count === undefined ? '' : ` · ${count}`}
      </h2>
      {balance}
    </div>
  );
}
