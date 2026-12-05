'use client';

import { useEffect, useState } from 'react';
import Loader from '../../../components/loader';
import { api, errorMessage } from '../../client';

type Usage = {
  monthStart: string;
  nextReset: string;
  timeZone: string;
  totalDelivered: number;
  freeService: number;
  billableService: number;
  remainingFree: number;
  freeTierLimit: number;
  freeEntry: number;
  unclassified: number;
};

const number = new Intl.NumberFormat();

export default function BillingUsagePage() {
  const [usage, setUsage] = useState<Usage>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api<Usage>('billing-usage', 'GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setUsage(data); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  const month = usage && new Intl.DateTimeFormat(undefined, {
    month: 'long', year: 'numeric', timeZone: usage.timeZone
  }).format(new Date(usage.monthStart));
  const used = usage && usage.freeTierLimit - usage.remainingFree;
  const metrics = usage && [
    { label: 'Total delivered messages', value: usage.totalDelivered },
    { label: 'Free service messages', value: usage.freeService },
    { label: 'Billable service messages', value: usage.billableService },
    { label: 'Estimated free messages remaining', value: usage.remainingFree }
  ];

  return <section className="page">
    <header className="billing-heading">
      <div className="page-heading"><h1>WhatsApp Billing &amp; Usage</h1>{month && <p>{month}</p>}</div>
      <button className="secondary" type="button" disabled={loading} onClick={() => setAttempt(value => value + 1)}>
        {loading && usage ? 'Refreshing…' : 'Refresh usage'}
      </button>
    </header>
    {error && <p className="error" role="alert">{error}</p>}
    {!usage && loading && <Loader label="Loading billing usage…" />}
    {usage && metrics && used !== undefined && <>
      <p className="muted">Usage is based on delivery events received by this inbox. Activity before tracking began or missing from the webhook may affect the totals.</p>
      <dl className="billing-metrics">
        {metrics.map(metric => <div className="panel panel-body" key={metric.label}>
          <dt>{metric.label}</dt><dd>{number.format(metric.value)}</dd>
        </div>)}
      </dl>
      <div className="panel panel-body billing-quota">
        <div className="billing-heading"><h2>Monthly free tier usage</h2><strong>{Math.round(100 * used / usage.freeTierLimit)}%</strong></div>
        <progress aria-label="Monthly free tier usage" max={usage.freeTierLimit} value={used} />
        <p>{number.format(used)} of {number.format(usage.freeTierLimit)} free messages used</p>
        {usage.billableService > 0 && used > usage.freeService && <p className="muted">Meta reported a billable service delivery, which indicates the free tier was exhausted. The free service total above includes only deliveries captured by this inbox.</p>}
        <div className="billing-reset">
          <h2>Next free tier reset</h2>
          <p>{new Intl.DateTimeFormat(undefined, {
            dateStyle: 'long', timeStyle: 'short', timeZone: usage.timeZone
          }).format(new Date(usage.nextReset))} · {usage.timeZone}</p>
        </div>
        {usage.freeEntry > 0 && <p className="muted">{number.format(usage.freeEntry)} free entry point deliveries did not use the monthly tier.</p>}
        {usage.unclassified > 0 && <p className="muted">{number.format(usage.unclassified)} deliveries have no confirmed pricing classification.</p>}
      </div>
    </>}
  </section>;
}
