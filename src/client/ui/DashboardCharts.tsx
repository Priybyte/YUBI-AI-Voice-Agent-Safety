import { ArrowDownToLine, BarChart3 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Props = {
  categories: Array<{ name: string; count: number }>;
  risk: Array<{ name: string; value: number }>;
  critical: number;
  onNavigate: (page: 'calls' | 'violations') => void;
};

const COLORS = ['#e7505b', '#ed9d44', '#8d75e8', '#45a2ad'];

export default function DashboardCharts({ categories, risk, critical, onNavigate }: Props) {
  const nonzeroRisk = risk.filter(item => item.value > 0);
  return <div className="chart-grid">
    <div className="panel chart-panel">
      <div className="panel-head"><div><h3>Violation categories</h3><p>Findings by policy area</p></div><button className="text-button" onClick={() => onNavigate('violations')}>View report <ArrowDownToLine size={14}/></button></div>
      <div className="chart-wrap">{categories.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={categories} margin={{top:12,right:15,left:-18,bottom:4}}><CartesianGrid stroke="#eff1f6" vertical={false}/><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{fill:'#8690a1',fontSize:11}} interval={0} angle={-13} textAnchor="end" height={44}/><YAxis tickLine={false} axisLine={false} tick={{fill:'#9aa2b1',fontSize:11}} allowDecimals={false}/><Tooltip cursor={{fill:'#f5f6fa'}}/><Bar dataKey="count" name="Violations" fill="#7367e8" radius={[5,5,0,0]} maxBarSize={38}/></BarChart></ResponsiveContainer> : <EmptyChart label="No policy findings yet"/>}</div>
    </div>
    <div className="panel chart-panel risk-panel">
      <div className="panel-head"><div><h3>Severity distribution</h3><p>Current review workload</p></div><span className="tiny-icon"><BarChart3 size={16}/></span></div>
      <div className="risk-chart-wrap">{nonzeroRisk.length ? <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={nonzeroRisk} dataKey="value" nameKey="name" innerRadius="63%" outerRadius="84%" paddingAngle={3} stroke="none">{nonzeroRisk.map((item,index)=><Cell key={item.name} fill={COLORS[['Critical','High','Medium','Low'].indexOf(item.name)]||COLORS[index%4]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer> : <EmptyChart label="No violations detected"/>}<div className="donut-center"><b>{critical}</b><span>critical</span></div></div>
      <div className="legend">{risk.map((item,index)=><div key={item.name}><i style={{background:COLORS[index%4]}}/>{item.name}<b>{item.value}</b></div>)}</div>
    </div>
  </div>;
}

function EmptyChart({ label }: { label: string }) { return <div className="empty-chart"><BarChart3 size={21}/><span>{label}</span></div>; }
