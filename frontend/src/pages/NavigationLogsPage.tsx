import React, { useState } from 'react';
import { 
  AlertOctagon, 
  AlertTriangle, 
  CheckCircle, 
  Download, 
  Filter, 
  Info, 
  RefreshCw, 
  ScrollText, 
  Search, 
  Trash2 
} from 'lucide-react';
import { LogEntry, RobotStatus } from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';

interface NavigationLogsPageProps {
  logs: LogEntry[];
  onRefreshLogs: () => void;
  status?: RobotStatus | null;
}

export const NavigationLogsPage: React.FC<NavigationLogsPageProps> = ({
  logs,
  onRefreshLogs,
  status = null,
}) => {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const filteredLogs = logs.filter((entry) => {
    const matchesCategory = filterCategory === 'all' || entry.category === filterCategory;
    const matchesSearch =
      searchQuery === '' ||
      entry.message.toLowerCase().includes(searchQuery.toLowerCase()) ||
      entry.level.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const getLevelBadge = (level: string) => {
    switch (level) {
      case 'CRITICAL':
        return <Badge variant="red" pulse>{level}</Badge>;
      case 'ERROR':
        return <Badge variant="red">{level}</Badge>;
      case 'WARNING':
        return <Badge variant="amber">{level}</Badge>;
      case 'NOTICE':
        return <Badge variant="purple">{level}</Badge>;
      default:
        return <Badge variant="slate">{level}</Badge>;
    }
  };

  const exportLogs = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(logs, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `spotmicro_logs_${Date.now()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  return (
    <div className="space-y-6">
      <SimulatedBanner status={status} />

      <Card
        title="Real-Time Event & Navigation Log"
        subtitle={`Displaying ${filteredLogs.length} events from circular buffer`}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={exportLogs}
              className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 transition text-xs font-mono flex items-center gap-1 border border-slate-300"
              title="Export JSON"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <button
              onClick={onRefreshLogs}
              className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 transition text-xs font-mono flex items-center gap-1 border border-slate-300"
              title="Refresh Logs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        }
      >
        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row gap-3 pb-4 mb-4 border-b border-slate-200">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search log messages..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-mono placeholder:text-slate-400 focus:outline-none focus:border-fiery-teal"
            />
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-mono">
            {['all', 'auto', 'destination', 'command', 'safety', 'scenario', 'timeout', 'system'].map((cat) => (
              <button
                key={cat}
                onClick={() => setFilterCategory(cat)}
                className={`px-2.5 py-1 rounded-md uppercase tracking-wider text-[11px] transition ${
                  filterCategory === cat
                    ? 'bg-fiery-teal text-white border border-fiery-teal shadow-2xs font-semibold'
                    : 'bg-slate-50 text-slate-600 hover:text-slate-900 border border-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Log Entries Table */}
        <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-xs font-mono text-slate-500">
              No matching log entries found.
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div
                key={entry.id}
                className="p-3 rounded-lg bg-slate-50 border border-slate-200 hover:border-fiery-teal/40 hover:bg-white transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 font-mono text-xs shadow-2xs"
              >
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <span className="text-[11px] text-slate-400 flex-shrink-0">
                    [{entry.time_str}]
                  </span>
                  {getLevelBadge(entry.level)}
                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600 uppercase flex-shrink-0 font-medium">
                    {entry.category}
                  </span>
                  <span className="text-slate-800 truncate" title={entry.message}>
                    {entry.message}
                  </span>
                </div>

                <div className="flex-shrink-0 text-[10px] text-fiery-rust font-semibold uppercase">
                  SIMULATED
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
};
