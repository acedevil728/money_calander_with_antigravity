import React, { useState, useEffect } from 'react';
import { PieChart, List, ChevronRight } from 'lucide-react';

export default function SummaryTab({ showToast }) {
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  
  const [entries, setEntries] = useState([]);
  
  // Drill-down Modal States
  const [drillDownTitle, setDrillDownTitle] = useState('');
  const [drillDownEntries, setDrillDownEntries] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const fetchEntries = async () => {
    const parts = selectedMonth.split('-');
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const lastDay = new Date(year, month, 0).getDate();
    
    const startDate = `${selectedMonth}-01`;
    const endDate = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;

    try {
      const res = await fetch(`/api/entries?start_date=${startDate}&end_date=${endDate}`);
      const data = await res.json();
      setEntries(data);
    } catch (err) {
      showToast('내역을 불러오지 못했습니다: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    fetchEntries();
  }, [selectedMonth]);

  // --- MONTH SELECTION GENERATOR (Past 12 months & Next 3 months) ---
  const getMonthOptions = () => {
    const options = [];
    const today = new Date();
    
    for (let i = -12; i <= 3; i++) {
      const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
      options.push({ val, label });
    }
    return options;
  };

  // --- PIVOT ROWS GENERATOR ---
  const buildPivotRows = () => {
    const data = {
      income: {},
      expense: {}
    };

    // Feed entries
    entries.forEach(e => {
      const type = e.type;
      if (!data[type][e.large]) data[type][e.large] = {};
      if (!data[type][e.large][e.small]) {
        data[type][e.large][e.small] = 0;
      }
      data[type][e.large][e.small] += e.amount;
    });

    const rows = [];
    const sumTotal = (arr) => arr.reduce((a, b) => a + b, 0);

    const types = [
      { key: 'income', label: '입금 (수익)' },
      { key: 'expense', label: '출금 (지출)' }
    ];

    types.forEach(t => {
      const typeKey = t.key;
      const typeData = data[typeKey];

      const typeRowIndex = rows.length;
      rows.push({
        key: typeKey,
        depth: 0,
        label: t.label,
        type: typeKey,
        large: '', small: '',
        total: 0
      });

      const largeKeys = Object.keys(typeData).sort();
      const largeSubRows = [];

      largeKeys.forEach(l => {
        const largeData = typeData[l];
        
        const largeRow = {
          key: `${typeKey}-${l}`,
          depth: 1,
          label: l,
          type: typeKey,
          large: l, small: '',
          total: 0
        };
        largeSubRows.push(largeRow);

        const smallKeys = Object.keys(largeData).sort();
        const smallSubRows = [];

        smallKeys.forEach(s => {
          const smallAmount = largeData[s];
          const smallRow = {
            key: `${typeKey}-${l}-${s}`,
            depth: 2,
            label: s,
            type: typeKey,
            large: l, small: s,
            total: smallAmount
          };
          smallSubRows.push(smallRow);
        });

        // Aggregate large
        largeRow.total = sumTotal(smallSubRows.map(r => r.total));
        largeSubRows.push(...smallSubRows);
      });

      // Aggregate type
      rows[typeRowIndex].total = sumTotal(largeSubRows.filter(r => r.depth === 1).map(r => r.total));
      rows.push(...largeSubRows);
    });

    return rows;
  };

  const pivotRows = buildPivotRows();

  // --- DRILL-DOWN HANDLER ---
  const handleDrillDown = (row) => {
    // If total is 0, don't drill down
    if (row.total === 0) return;

    let title = '';
    let filtered = [];

    // Construct path title and filter matching entries
    if (row.depth === 0) {
      title = row.label;
      filtered = entries.filter(e => e.type === row.type);
    } else if (row.depth === 1) {
      title = `${row.type === 'income' ? '입금' : '출금'} ➔ ${row.large}`;
      filtered = entries.filter(e => e.type === row.type && e.large === row.large);
    } else if (row.depth === 2) {
      title = `${row.type === 'income' ? '입금' : '출금'} ➔ ${row.large} ➔ ${row.small}`;
      filtered = entries.filter(e => e.type === row.type && e.large === row.large && e.small === row.small);
    }

    setDrillDownTitle(title);
    setDrillDownEntries(filtered);
    setIsModalOpen(true);
  };

  return (
    <div>
      {/* Header */}
      <div className="tab-header">
        <div>
          <h1 className="tab-title">월별 요약 (Monthly Summary)</h1>
          <p className="tab-subtitle">월 단위 요약 피벗 테이블과 금액 클릭 시 발생 세부 목록을 조회하는 드릴다운 기능을 제공합니다.</p>
        </div>
        
        <select 
          className="input-field" 
          style={{ width: '180px' }}
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
        >
          {getMonthOptions().map(opt => (
            <option key={opt.val} value={opt.val}>{opt.label}</option>
          ))}
        </select>
      </div>

      {/* Summary Pivot Card */}
      <div className="glass-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.25rem' }}>
          <PieChart size={20} style={{ color: 'var(--accent-primary)' }} />
          <h2 className="stat-label" style={{ fontSize: '1rem', color: 'var(--text-primary)' }}>
            {selectedMonth.split('-')[0]}년 {parseInt(selectedMonth.split('-')[1], 10)}월 입출금 총합계 (피벗 요약)
          </h2>
        </div>

        <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
          💡 분류 항목명이나 금액을 클릭하면 해당 분류에 포함된 <strong>상세 거래 내역 리스트</strong>를 즉시 조회할 수 있습니다.
        </p>

        <div className="table-container">
          <table className="pivot-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>분류 계층</th>
                <th style={{ width: '250px', textAlign: 'right' }}>해당 월 금액 합계</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan="2" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
                    선택하신 월에 집계할 거래 내역이 없습니다.
                  </td>
                </tr>
              ) : (
                pivotRows.map(row => {
                  const depthClass = 
                    row.depth === 0 ? 'pivot-row-type' :
                    row.depth === 1 ? 'pivot-row-large' :
                    'pivot-row-small';

                  const amountColor = 
                    row.type === 'income' ? 'amount-income' : 'amount-expense';

                  return (
                    <tr 
                      key={row.key} 
                      className={depthClass} 
                      onClick={() => handleDrillDown(row)}
                      style={{ cursor: row.total > 0 ? 'pointer' : 'default' }}
                    >
                      <td style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>{row.label}</span>
                        {row.total > 0 && <ChevronRight size={12} style={{ color: 'var(--text-muted)' }} />}
                      </td>
                      <td className={`pivot-cell-amount ${row.total > 0 ? amountColor : ''}`} style={{ fontWeight: row.depth < 2 ? 'bold' : 'normal' }}>
                        {row.total > 0 ? `${row.total.toLocaleString()} 원` : '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Drill-down Simple List Modal */}
      {isModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: '600px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <List size={18} style={{ color: 'var(--accent-primary)' }} />
                <h3 className="modal-title">{drillDownTitle} 상세 거래 리스트</h3>
              </div>
              <button className="modal-close" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            
            <div className="modal-body" style={{ padding: '1rem' }}>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                선택한 카테고리 기준 해당 월에 발생한 세부 내역 목록입니다 (날짜와 내역 중심 표기).
              </p>
              
              <div className="table-container" style={{ maxHeight: '400px' }}>
                <table className="base-table">
                  <thead>
                    <tr>
                      <th style={{ width: '120px' }}>날짜</th>
                      <th>상세 내역</th>
                      <th style={{ textAlign: 'right', width: '140px' }}>금액</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drillDownEntries.map(e => (
                      <tr key={e.id}>
                        <td style={{ fontSize: '0.8125rem' }}>{e.date}</td>
                        <td style={{ fontWeight: '500' }}>
                          {e.description || '내역 없음'}
                          {e.fixed_expense_id && (
                            <span style={{ fontSize: '0.6875rem', color: 'var(--accent-warning)', marginLeft: '6px' }}>[🔄고정]</span>
                          )}
                          {e.is_card === 1 && (
                            <span style={{ fontSize: '0.6875rem', color: 'var(--accent-primary)', marginLeft: '6px' }}>[💳카드]</span>
                          )}
                        </td>
                        <td className={e.type === 'income' ? 'amount-income' : 'amount-expense'} style={{ textAlign: 'right', fontWeight: 'bold' }}>
                          {e.type === 'income' ? '+' : '-'}{e.amount.toLocaleString()}원
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>닫기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
