'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../../client';
import Loader from '../../../components/loader';
import { ChannelSelect } from '../../../components/channel-select';

type Report = {
  summary: { incoming: number; outgoing: number; delivered: number; failed: number };
  staff: { id: string; name: string; email: string; replies: number }[];
};
const metrics = [
  ['incoming', 'Incoming messages'], ['outgoing', 'Outgoing attempts'],
  ['delivered', 'Delivered or read'], ['failed', 'Failed']
] as const;
const dateField = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

export default function ReportsPage() {
  const [range, setRange] = useState(() => ({ from: dateField(-6), to: dateField(), channel: 'all' }));
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    api<Report>('reports?' + new URLSearchParams(range), 'GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setReport(data); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [range]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setLoading(true);
    setError('');
    setReport(undefined);
    setRange({ from: String(data.get('from')), to: String(data.get('to')), channel: String(data.get('channel')) });
  }

  return <section className="page">
    <header className="page-heading"><h1>Reports</h1><p>Message volume and team activity for the last 20 days. Date ranges use UTC.</p></header>
    <form className="panel panel-body report-filter" onSubmit={apply}>
      <label>From<input name="from" type="date" defaultValue={range.from} min={dateField(-20)} max={dateField()} required /></label>
      <label>To<input name="to" type="date" defaultValue={range.to} min={dateField(-20)} max={dateField()} required /></label>
      <label>Channel<ChannelSelect /></label>
      <button disabled={loading}>Apply filters</button>
    </form>
    {loading && <Loader label="Loading report…" />}
    {error && <p className="error" role="alert">{error}</p>}
    {report && <>
      <dl className="metrics">{metrics.map(([key, label]) => <div className="panel metric" key={key}><dt>{label}</dt><dd>{report.summary[key].toLocaleString()}</dd></div>)}</dl>
      <div className="panel">
        <div className="panel-heading"><h2>Replies by team member</h2></div>
        {report.staff.length ? <div className="table-wrap"><table>
          <thead><tr><th>Member</th><th>Replies sent</th></tr></thead>
          <tbody>{report.staff.map(member => <tr key={member.id}><td><strong>{member.name}</strong><small>{member.email}</small></td><td>{member.replies.toLocaleString()}</td></tr>)}</tbody>
        </table></div> : <p className="panel-body muted">No staff replies sent in this range.</p>}
      </div>
    </>}
  </section>;
}
