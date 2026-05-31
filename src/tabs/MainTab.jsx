import React, { useState, useEffect } from 'react';
import { LayoutDashboard, Download, AlertTriangle, TrendingUp, TrendingDown, Wallet, List } from 'lucide-react';

export default function MainTab({ showToast }) {
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [entries, setEntries] = useState([]);
  
  // Export States
  const [exportStart, setExportStart] = useState('');
  const [exportEnd, setExportEnd] = useState('');
  const [showExportModal, setShowExportModal] = useState(false);
  const [isExportWarning, setIsExportWarning] = useState(false);

  // Drill-down Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [drillDownTitle, setDrillDownTitle] = useState('');
  const [drillDownEntries, setDrillDownEntries] = useState([]);

  const handleCellClick = (row, monthIdx) => {
    let filtered = [];
    let title = '';

    const baseFilter = (e) => {
      if (row.depth === 0) {
        return e.type === row.type;
      } else if (row.depth === 1) {
        return e.type === row.type && e.large === row.large;
      } else if (row.depth === 2) {
        return e.type === row.type && e.large === row.large && e.small === row.small;
      }
      return false;
    };

    if (monthIdx !== null) {
      const targetMonthStr = `${selectedYear}-${String(monthIdx + 1).padStart(2, '0')}`;
      filtered = entries.filter(e => e.date.startsWith(targetMonthStr) && baseFilter(e));
      
      let pathTitle = '';
      if (row.depth === 0) {
        pathTitle = row.label;
      } else if (row.depth === 1) {
        pathTitle = `${row.type === 'income' ? '입금' : '출금'} ➔ ${row.large}`;
      } else if (row.depth === 2) {
        pathTitle = `${row.type === 'income' ? '입금' : '출금'} ➔ ${row.large} ➔ ${row.small}`;
      }
      title = `${selectedYear}년 ${monthIdx + 1}월 ${pathTitle}`;
    } else {
      filtered = entries.filter(e => baseFilter(e));
      
      let pathTitle = '';
      if (row.depth === 0) {
        pathTitle = row.label;
      } else if (row.depth === 1) {
        pathTitle = `${row.type === 'income' ? '입금' : '출금'} ➔ ${row.large}`;
      } else if (row.depth === 2) {
        pathTitle = `${row.type === 'income' ? '입금' : '출금'} ➔ ${row.large} ➔ ${row.small}`;
      }
      title = `${selectedYear}년 연간 ${pathTitle}`;
    }

    setDrillDownTitle(title);
    setDrillDownEntries(filtered);
    setIsModalOpen(true);
  };

  const fetchEntries = async () => {
    try {
      const res = await fetch(`/api/entries?start_date=${selectedYear}-01-01&end_date=${selectedYear}-12-31`);
      const data = await res.json();
      setEntries(data);
    } catch (err) {
      showToast('내역을 불러오지 못했습니다: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    fetchEntries();
  }, [selectedYear]);

  // Set default export dates
  useEffect(() => {
    const today = new Date();
    const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    
    // Format YYYY-MM-DD
    const formatDateStr = (d) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    
    setExportStart(formatDateStr(firstDay));
    setExportEnd(formatDateStr(lastDay));
  }, [showExportModal]);

  // Check if date range is > 1 month
  useEffect(() => {
    if (!exportStart || !exportEnd) return;
    const start = new Date(exportStart);
    const end = new Date(exportEnd);
    
    // Calculate difference in months
    const diffTime = Math.abs(end - start);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays > 31) {
      setIsExportWarning(true);
    } else {
      setIsExportWarning(false);
    }
  }, [exportStart, exportEnd]);

  // Get current month summary stats (KST timezone)
  const getCurrentMonthStats = () => {
    const today = new Date();
    const currentYearMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    
    let income = 0;
    let expense = 0;

    entries.forEach(e => {
      if (e.date.startsWith(currentYearMonth)) {
        if (e.type === 'income') income += e.amount;
        else expense += e.amount;
      }
    });

    return {
      income,
      expense,
      balance: income - expense,
      monthLabel: `${today.getMonth() + 1}월`
    };
  };

  const monthStats = getCurrentMonthStats();

  // --- HIERARCHICAL PIVOT TABLE BUILDER ---
  const buildPivotRows = () => {
    // Structure: type -> large -> small
    const data = {
      income: {},
      expense: {}
    };

    // Helper to insert into hierarchy
    const add = (type, large, small, monthIdx, amount) => {
      if (!data[type][large]) data[type][large] = {};
      if (!data[type][large][small]) {
        data[type][large][small] = Array(12).fill(0);
      }
      data[type][large][small][monthIdx] += amount;
    };

    // Feed entries into hierarchy
    entries.forEach(e => {
      const parts = e.date.split('-');
      const month = parseInt(parts[1], 10);
      const monthIdx = month - 1;
      add(e.type, e.large, e.small, monthIdx, e.amount);
    });

    const rows = [];

    // Helper to calculate totals of children
    const sumMonths = (...arrays) => {
      const result = Array(12).fill(0);
      arrays.forEach(arr => {
        for (let i = 0; i < 12; i++) {
          result[i] += arr[i];
        }
      });
      return result;
    };

    const sumTotal = (arr) => arr.reduce((a, b) => a + b, 0);

    // Build the rows array in preorder traversal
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
        months: Array(12).fill(0),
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
          large: l,
          type: typeKey,
          months: Array(12).fill(0),
          total: 0
        };
        largeSubRows.push(largeRow);

        const smallKeys = Object.keys(largeData).sort();
        const smallSubRows = [];

        smallKeys.forEach(s => {
          const smallMonths = largeData[s];
          const smallRow = {
            key: `${typeKey}-${l}-${s}`,
            depth: 2,
            label: s,
            large: l,
            small: s,
            type: typeKey,
            months: smallMonths,
            total: sumTotal(smallMonths)
          };
          smallSubRows.push(smallRow);
        });

        // Aggregate large row
        const childMonthsList = smallSubRows.map(r => r.months);
        largeRow.months = sumMonths(...childMonthsList);
        largeRow.total = sumTotal(largeRow.months);

        largeSubRows.push(...smallSubRows);
      });

      // Aggregate type row
      const childMonthsList = largeSubRows.filter(r => r.depth === 1).map(r => r.months);
      rows[typeRowIndex].months = sumMonths(...childMonthsList);
      rows[typeRowIndex].total = sumTotal(rows[typeRowIndex].months);

      rows.push(...largeSubRows);
    });

    return rows;
  };

  const pivotRows = buildPivotRows();

  // CSV Exporter Handler
  const handleExportCSV = async () => {
    try {
      const res = await fetch(`/api/entries?start_date=${exportStart}&end_date=${exportEnd}`);
      const data = await res.json();
      
      if (data.length === 0) {
        showToast('해당 기간에 출력할 데이터가 없습니다.', 'warning');
        return;
      }

      // Prepare CSV contents
      // Add BOM to support Excel Korean display
      let csvContent = '\uFEFF';
      csvContent += '거래번호,날짜,구분,대분류,소분류,상세내역,금액,결제구분,카드명,할부개월수\n';
      
      data.forEach(e => {
        const payMethod = e.fixed_expense_id ? '고정지출' : e.is_card === 1 ? '신용카드' : '현금/기타';
        const cardName = e.card_name || '';
        const instMonths = e.is_card === 1 ? e.installment_months : '';

        // Clean commas/quotes in details
        const desc = (e.description || '').replace(/"/g, '""');
        
        csvContent += `${e.id},${e.date},${e.type === 'income' ? '입금' : '출금'},${e.large},${e.small},"${desc}",${e.amount},${payMethod},${cardName},${instMonths}\n`;
      });

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `ledger_export_${exportStart}_to_${exportEnd}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showToast('입출금 내역 CSV 파일이 정상 저장되었습니다.', 'success');
      setShowExportModal(false);
    } catch (err) {
      showToast('CSV 추출에 실패했습니다: ' + err.message, 'error');
    }
  };

  return (
    <div>
      {/* Header */}
      <div className="tab-header">
        <div>
          <h1 className="tab-title">가계부 대시보드 (Dashboard)</h1>
          <p className="tab-subtitle">월간 수익/소비 지표 요약 및 연간 입출금 계층형 집계표를 제공합니다.</p>
        </div>
        
        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <select 
            className="input-field" 
            style={{ width: '120px' }}
            value={selectedYear}
            onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
          >
            {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 3 + i).map(yr => (
              <option key={yr} value={yr}>{yr}년</option>
            ))}
          </select>
          
          <button className="btn btn-secondary" onClick={() => setShowExportModal(true)}>
            <Download size={16} />
            내역 CSV 추출
          </button>
        </div>
      </div>

      {/* Stats Widgets */}
      <div className="grid-cols-3">
        
        <div className="glass-card stat-widget">
          <div className="stat-icon income">
            <TrendingUp size={24} />
          </div>
          <div>
            <div className="stat-label">이번 달 수입 ({monthStats.monthLabel})</div>
            <div className="stat-value" style={{ color: 'var(--accent-income)' }}>
              +{monthStats.income.toLocaleString()}원
            </div>
          </div>
        </div>

        <div className="glass-card stat-widget">
          <div className="stat-icon expense">
            <TrendingDown size={24} />
          </div>
          <div>
            <div className="stat-label">이번 달 지출 ({monthStats.monthLabel})</div>
            <div className="stat-value" style={{ color: 'var(--accent-expense)' }}>
              -{monthStats.expense.toLocaleString()}원
            </div>
          </div>
        </div>

        <div className="glass-card stat-widget">
          <div className="stat-icon primary">
            <Wallet size={24} />
          </div>
          <div>
            <div className="stat-label">이번 달 잔액 ({monthStats.monthLabel})</div>
            <div className="stat-value" style={{ color: monthStats.balance >= 0 ? 'var(--accent-income)' : 'var(--accent-expense)' }}>
              {monthStats.balance >= 0 ? '+' : ''}{monthStats.balance.toLocaleString()}원
            </div>
          </div>
        </div>

      </div>

      {/* Hierarchical Pivot Table */}
      <div className="glass-card">
        <h2 className="stat-label" style={{ marginBottom: '1.25rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
          {selectedYear}년 연간 월별 피벗 테이블 집계
        </h2>

        <div className="table-container">
          <table className="pivot-table">
            <thead>
              <tr>
                <th style={{ minWidth: '180px', textAlign: 'left' }}>분류 계층</th>
                {Array.from({ length: 12 }, (_, i) => (
                  <th key={i} style={{ width: '70px' }}>{i + 1}월</th>
                ))}
                <th style={{ width: '90px' }}>합계</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan="14" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
                    해당 연도에 기록된 가계부 내역이 없습니다. [내역 입력] 탭에서 내역을 추가해 주십시오.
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
                    <tr key={row.key} className={depthClass}>
                      <td style={{ whiteSpace: 'nowrap' }}>{row.label}</td>
                      {row.months.map((amt, idx) => (
                        <td 
                          key={idx} 
                          className={`pivot-cell-amount ${amt > 0 ? amountColor : ''}`}
                          style={{ cursor: amt > 0 ? 'pointer' : 'default' }}
                          onClick={() => amt > 0 && handleCellClick(row, idx)}
                        >
                          {amt > 0 ? amt.toLocaleString() : '-'}
                        </td>
                      ))}
                      <td 
                        className={`pivot-cell-amount pivot-total-col ${row.total > 0 ? amountColor : ''}`}
                        style={{ cursor: row.total > 0 ? 'pointer' : 'default' }}
                        onClick={() => row.total > 0 && handleCellClick(row, null)}
                      >
                        {row.total > 0 ? row.total.toLocaleString() : '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CSV Export Modal */}
      {showExportModal && (
        <div className="modal-backdrop">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">입출금 내역 CSV 내보내기</h3>
              <button className="modal-close" onClick={() => setShowExportModal(false)}>×</button>
            </div>
            
            <div className="modal-body">
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">시작 날짜</label>
                  <input 
                    type="date" 
                    className="input-field" 
                    value={exportStart}
                    onChange={(e) => setExportStart(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">종료 날짜</label>
                  <input 
                    type="date" 
                    className="input-field" 
                    value={exportEnd}
                    onChange={(e) => setExportEnd(e.target.value)}
                  />
                </div>
              </div>

              {isExportWarning && (
                <div className="warning-alert" style={{ marginTop: '0.5rem' }}>
                  <AlertTriangle size={16} className="warning-icon" />
                  <span>
                    <strong>주의:</strong> 조회 기간이 1개월(31일)을 초과할 경우, 대량의 데이터가 출력되어 속도가 다소 느려지거나 정산 집계가 지연될 수 있습니다.
                  </span>
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowExportModal(false)}>취소</button>
              <button className="btn btn-primary" onClick={handleExportCSV}>다운로드</button>
            </div>
          </div>
        </div>
      )}

      {/* Drill-down Detail Modal */}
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
                선택한 항목 및 기간 기준 발생한 세부 내역 목록입니다.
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
                    {drillDownEntries.length === 0 ? (
                      <tr>
                        <td colSpan="3" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                          상세 거래 내역이 없습니다.
                        </td>
                      </tr>
                    ) : (
                      drillDownEntries.map(e => (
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
                      ))
                    )}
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
