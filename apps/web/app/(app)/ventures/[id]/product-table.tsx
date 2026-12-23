import type { ProductPerformance } from "@kiln/mirror";
import { Empty, formatCount, formatMicros } from "@kiln/ui";

export function ProductTable({ products, currency }: { products: readonly ProductPerformance[]; currency: string | null }) {
  if (products.length === 0) return <Empty title="Nothing sold yet" body="Each product appears here with its first order." />;
  const most = Math.max(1, ...products.flatMap(({ units, previousUnits }) => [units, previousUnits]));
  return (
    <table className="k-products">
      <thead><tr><th scope="col">Product</th><th scope="col">Units</th><th scope="col">Before</th><th scope="col">Revenue</th></tr></thead>
      <tbody>
        {products.map((product) => (
          <tr key={product.sku} data-falling={product.previousUnits >= 8 && product.units <= product.previousUnits * 0.7}>
            <th scope="row">
              {product.title}
              <span className="k-product-bars" aria-hidden="true"><i data-bar="now" style={{ width: `${(product.units / most) * 100}%` }} /><i data-bar="before" style={{ width: `${(product.previousUnits / most) * 100}%` }} /></span>
            </th>
            <td>{formatCount(product.units)}</td>
            <td className="k-muted-cell">{formatCount(product.previousUnits)}</td>
            <td>{currency ? formatMicros(product.revenueMicros, currency) : "Unknown"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
