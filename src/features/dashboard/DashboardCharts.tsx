/**
 * Lazy-loaded charts for the dashboard. Lives in its own module so the sell
 * route (and every non-dashboard route) never bundles recharts.
 */
import { useMemo } from 'react';
import {
  BarChart,
  Bar,
  LineChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Label,
} from 'recharts';
import { formatCentsPlain, toCents } from '@/lib/money';
import type { DailySalesRow, ProductPerformanceRow, SalesByMethodRow } from '@/types/db';
import { computeMethodSplit, topProductsByRevenue, topProductsByUnits } from './dashboardHelpers';

const PALETTE = ['#22d3ee', '#34d399', '#fbbf24', '#f87171', '#a78bfa'];

interface DashboardChartsProps {
  daily: readonly DailySalesRow[];
  methods: readonly SalesByMethodRow[];
  products: readonly ProductPerformanceRow[];
  profitCents: number;
}

function DashboardCharts({
  daily,
  methods,
  products,
  profitCents,
}: DashboardChartsProps): JSX.Element {
  const split = useMemo(() => computeMethodSplit(methods), [methods]);
  const byUnits = useMemo(() => topProductsByUnits(products), [products]);
  const byRevenue = useMemo(() => topProductsByRevenue(products), [products]);
  const totalMethod = split.cash + split.mpesa + split.card + split.tab;

  const dayData = daily.map((d) => ({ day: d.day, revenue: toCents(d.revenue) }));
  const methodData = [
    { name: 'Cash', amount: split.cash, fill: PALETTE[0] },
    { name: 'M-Pesa', amount: split.mpesa, fill: PALETTE[1] },
    { name: 'Card', amount: split.card, fill: PALETTE[2] },
    { name: 'Tab', amount: split.tab, fill: PALETTE[3] },
  ].filter((item) => item.amount > 0);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-fg">Revenue by day</h3>
          <p className="text-xs text-muted">Africa/Nairobi day boundaries</p>
        </div>
        {dayData.length === 0 ? (
          <p className="text-sm text-muted">No sales recorded in this range.</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={dayData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={(value) => formatCentsPlain(Math.round(Number(value)))} />
              <Tooltip
                formatter={(value) => `KSh ${formatCentsPlain(Math.round(Number(value)))}`}
              />
              <Area
                type="monotone"
                dataKey="revenue"
                stroke="#22d3ee"
                fill="#22d3ee"
                fillOpacity={0.15}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <h3 className="text-sm font-semibold text-fg mb-4">Revenue by payment method</h3>
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={methodData}
                dataKey="amount"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={70}
                outerRadius={110}
                paddingAngle={2}
              >
                <Tooltip
                  formatter={(value, name) => {
                    const cents = Math.round(Number(value));
                    return `${name}: KSh ${formatCentsPlain(cents)} (${totalMethod > 0 ? `${Math.round((cents / totalMethod) * 100)}%` : '0%'})`;
                  }}
                />
                <Label />
                {methodData.map((item, i) => (
                  <Cell key={`method-cell-${i}`} fill={item.fill} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          {methodData.map((item) => (
            <div key={item.name} className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: item.fill }}
                aria-hidden="true"
              />
              <span className="text-muted">{item.name}</span>
              <span className="ml-auto text-fg font-semibold">
                {formatCentsPlain(item.amount)}{' '}
                {totalMethod > 0 ? `(${Math.round((item.amount / totalMethod) * 100)}%)` : '(0%)'}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div>
          <h3 className="text-sm font-semibold text-fg mb-3">Top 10 by units sold</h3>
          <ProductBars data={byUnits} valueKey="units_sold" unit="units" fill="#34d399" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-fg mb-3">Top 10 by revenue</h3>
          <ProductBars data={byRevenue} valueKey="revenue" unit="KES" fill="#a78bfa" />
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex items-baseline justify-between mb-3">
          <h3 className="text-sm font-semibold text-fg">Profit</h3>
          <span className={`num font-bold ${profitCents < 0 ? 'text-danger' : 'text-fg'}`}>
            {profitCents >= 0 ? '+' : '-'}
            {formatCentsPlain(Math.abs(profitCents))}
          </span>
        </div>
        <p className="text-xs text-muted">
          Revenue − cost from completed sales (sale_items unit_cost snapshot).
        </p>
      </section>
    </div>
  );
}

interface ProductBarsProps {
  data: readonly ProductPerformanceRow[];
  valueKey: 'units_sold' | 'revenue';
  unit: string;
  fill: string;
}

function ProductBars({ data, valueKey, unit, fill }: ProductBarsProps): JSX.Element {
  const chartData = data.map((p) => ({ name: p.product_name, value: p[valueKey] }));
  const total = chartData.reduce((sum, item) => sum + Number(item.value), 0);
  return (
    <div className="h-[260px]">
      {chartData.length === 0 ? (
        <p className="text-sm text-muted mt-10">No products sold in this range.</p>
      ) : (
        <ResponsiveContainer width="100%" height={240}>
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ left: 80, right: 20, top: 20, bottom: 10 }}
          >
            <XAxis type="number" dataKey="value" tick={{ fontSize: 11 }} />
            <YAxis dataKey="name" type="category" tick={{ fontSize: 11 }} />
            <Tooltip
              formatter={(value) => {
                const cents = Math.round(Number(value));
                return unit === 'KES' ? `KSh ${formatCentsPlain(cents)}` : `${cents} units`;
              }}
            />
            <Bar dataKey="value" fill={fill} radius={[0, 6, 6, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
      <div className="mt-2 text-xs text-muted text-right">
        {total} {unit === 'KES' ? 'total revenue' : 'total units'}
      </div>
    </div>
  );
}

export default DashboardCharts;
