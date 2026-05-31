import React, { useState, useEffect } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Edit2, Check, X, ShieldAlert, Trash2 } from 'lucide-react';

export default function CalendarTab({ showToast }) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [entries, setEntries] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedDateStr, setSelectedDateStr] = useState(new Date().toISOString().split('T')[0]);

  // Inline editing row states
  const [editingId, setEditingId] = useState(null); // id of entry being edited
  const [editLarge, setEditLarge] = useState('');
  const [editSmall, setEditSmall] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAmountText, setEditAmountText] = useState('');
  const [editAmountVal, setEditAmountVal] = useState(0);

  // Edit confirmation states
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmPayload, setConfirmPayload] = useState(null);

  // Calendar dates generation
  const buildCalendarCells = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth(); // 0-11

    const firstDay = new Date(year, month, 1);
    const startDayOfWeek = firstDay.getDay();

    const lastDay = new Date(year, month + 1, 0);
    const numDays = lastDay.getDate();

    const prevMonthLastDay = new Date(year, month, 0).getDate();
    const cells = [];

    // Pre-padding
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const day = prevMonthLastDay - i;
      const mVal = month === 0 ? 12 : month;
      const yVal = month === 0 ? year - 1 : year;
      cells.push({
        dateStr: `${yVal}-${String(mVal).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        dayNum: day,
        isCurrentMonth: false
      });
    }

    // Current month
    for (let i = 1; i <= numDays; i++) {
      cells.push({
        dateStr: `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`,
        dayNum: i,
        isCurrentMonth: true
      });
    }

    // Post-padding
    const remaining = 7 - (cells.length % 7);
    if (remaining < 7) {
      for (let i = 1; i <= remaining; i++) {
        const mVal = month === 11 ? 1 : month + 2;
        const yVal = month === 11 ? year + 1 : year;
        cells.push({
          dateStr: `${yVal}-${String(mVal).padStart(2, '0')}-${String(i).padStart(2, '0')}`,
          dayNum: i,
          isCurrentMonth: false
        });
      }
    }

    return cells;
  };

  const calendarCells = buildCalendarCells();

  // Load entries for current calendar range
  const loadCalendarData = async () => {
    if (calendarCells.length === 0) return;
    const start = calendarCells[0].dateStr;
    const end = calendarCells[calendarCells.length - 1].dateStr;

    try {
      const res = await fetch(`/api/entries?start_date=${start}&end_date=${end}`);
      const data = await res.json();
      setEntries(data);

      const catRes = await fetch('/api/categories');
      const cats = await catRes.json();
      setCategories(cats);
    } catch (err) {
      showToast('달력 데이터를 불러오지 못했습니다: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    loadCalendarData();
  }, [currentDate]);

  // Month navigation helpers
  const handlePrevMonth = () => {
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  // Aggregate sums per date
  const dailySums = {};
  entries.forEach(e => {
    if (!dailySums[e.date]) {
      dailySums[e.date] = { income: 0, expense: 0 };
    }
    if (e.type === 'income') {
      dailySums[e.date].income += e.amount;
    } else {
      dailySums[e.date].expense += e.amount;
    }
  });

  // Selected date entries filter
  const selectedEntries = entries.filter(e => e.date === selectedDateStr);

  // --- INLINE EDIT TRIGGER ---
  const startInlineEdit = (entry) => {
    setEditingId(entry.id);
    setEditLarge(entry.large);
    setEditSmall(entry.small);
    setEditDescription(entry.description || '');
    setEditAmountVal(entry.amount);
    setEditAmountText(entry.amount.toLocaleString('ko-KR'));
  };

  const cancelInlineEdit = () => {
    setEditingId(null);
  };

  const handleEditAmountChange = (e) => {
    const rawVal = e.target.value.replace(/,/g, '');
    if (rawVal === '') {
      setEditAmountText('');
      setEditAmountVal(0);
      return;
    }
    if (/^\d+$/.test(rawVal)) {
      const num = parseInt(rawVal, 10);
      setEditAmountVal(num);
      setEditAmountText(num.toLocaleString('ko-KR'));
    }
  };

  // Cascading categories for inline editor
  const currentEditingEntry = entries.find(e => e.id === editingId);
  const editType = currentEditingEntry ? currentEditingEntry.type : 'expense';

  const editLargeList = [
    ...new Set(categories.filter(c => c.type === editType).map(c => c.large))
  ].filter(l => l !== '미분류');

  const editSmallList = [
    ...new Set(
      categories
        .filter(c => c.type === editType && c.large === editLarge)
        .map(c => c.small)
    )
  ].filter(s => s !== '미분류');

  // Trigger Save Confirmation
  const handleRequestSave = (e, entry) => {
    e.preventDefault();

    if (!editLarge || !editSmall) {
      showToast('대분류, 소분류 카테고리를 올바르게 선택하십시오.', 'warning');
      return;
    }

    if (editAmountVal <= 0) {
      showToast('금액은 0보다 큰 양수만 가능합니다.', 'warning');
      return;
    }

    // Prepare confirmation payload
    setConfirmPayload({
      id: entry.id,
      date: entry.date,
      type: entry.type,
      large: editLarge,
      small: editSmall,
      description: editDescription.trim(),
      amount: editAmountVal,
      is_card: entry.is_card,
      card_id: entry.card_id,
      installment_months: entry.installment_months
    });

    setShowConfirmModal(true);
  };

  const handleConfirmSave = async () => {
    if (!confirmPayload) return;
    try {
      const res = await fetch(`/api/entries/${confirmPayload.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(confirmPayload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      showToast('거래 내역이 성공적으로 수정되었습니다.', 'success');
      setEditingId(null);
      setShowConfirmModal(false);
      loadCalendarData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteEntry = async (id) => {
    if (!window.confirm('정말 이 내역을 삭제하시겠습니까?')) return;
    try {
      const res = await fetch(`/api/entries/${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      showToast('내역이 삭제되었습니다.', 'success');
      loadCalendarData();
    } catch (err) {
      showToast('삭제 실패: ' + err.message, 'error');
    }
  };

  return (
    <div>
      {/* Tab Header */}
      <div className="tab-header">
        <div>
          <h1 className="tab-title">달력 보기 (Calendar View)</h1>
          <p className="tab-subtitle">날짜별 입금/출금 합계를 달력에 집계하여 일자별 상세 내역을 인라인 수정합니다.</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <button className="btn btn-secondary" style={{ padding: '0.5rem' }} onClick={handlePrevMonth}>
            <ChevronLeft size={18} />
          </button>
          <span style={{ fontSize: '1.125rem', fontWeight: '700', minWidth: '110px', textAlign: 'center' }}>
            {currentDate.getFullYear()}년 {currentDate.getMonth() + 1}월
          </span>
          <button className="btn btn-secondary" style={{ padding: '0.5rem' }} onClick={handleNextMonth}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="calendar-container">
        {['일', '월', '화', '수', '목', '금', '토'].map(d => (
          <div key={d} className="calendar-header-cell">{d}</div>
        ))}
        {calendarCells.map((cell, idx) => {
          const sums = dailySums[cell.dateStr] || { income: 0, expense: 0 };
          const isSelected = selectedDateStr === cell.dateStr;
          const isToday = new Date().toISOString().split('T')[0] === cell.dateStr;

          return (
            <div 
              key={idx}
              className={`calendar-day-cell ${cell.isCurrentMonth ? '' : 'other-month'} ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
              onClick={() => setSelectedDateStr(cell.dateStr)}
            >
              <span className="calendar-day-num">{cell.dayNum}</span>
              
              <div className="calendar-day-sums">
                {sums.income > 0 && (
                  <span className="cal-sum-in">+{sums.income.toLocaleString()}</span>
                )}
                {sums.expense > 0 && (
                  <span className="cal-sum-out">-{sums.expense.toLocaleString()}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Daily Entries List Below Calendar */}
      <div className="glass-card">
        <h2 className="stat-label" style={{ marginBottom: '1.25rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
          🔍 {selectedDateStr.split('-')[0]}년 {parseInt(selectedDateStr.split('-')[1], 10)}월 {parseInt(selectedDateStr.split('-')[2], 10)}일 상세 거래 내역
        </h2>

        <div className="table-container">
          <table className="base-table">
            <thead>
              <tr>
                <th style={{ width: '80px' }}>구분</th>
                <th style={{ width: '120px' }}>대분류</th>
                <th style={{ width: '120px' }}>소분류</th>
                <th>상세 내용</th>
                <th style={{ width: '150px', textAlign: 'right' }}>금액</th>
                <th style={{ width: '120px' }}>출처/결제수단</th>
                <th style={{ width: '100px', textAlign: 'center' }}>동작</th>
              </tr>
            </thead>
            <tbody>
              {selectedEntries.length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    선택한 날짜에 기록된 거래 내역이 없습니다.
                  </td>
                </tr>
              ) : (
                selectedEntries.map(entry => {
                  const isEditing = editingId === entry.id;

                  if (isEditing) {
                    return (
                      <tr key={entry.id} style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)' }}>
                        <td>
                          <span className={`badge badge-${entry.type === 'income' ? 'income' : 'expense'}`}>
                            {entry.type === 'income' ? '수익' : '지출'}
                          </span>
                        </td>
                        <td>
                          <select 
                            className="input-field" 
                            style={{ padding: '0.4rem' }}
                            value={editLarge}
                            onChange={(e) => { setEditLarge(e.target.value); setEditSmall(''); }}
                          >
                            <option value="">대분류</option>
                            {editLargeList.map(l => <option key={l} value={l}>{l}</option>)}
                          </select>
                        </td>
                        <td>
                          <select 
                            className="input-field" 
                            style={{ padding: '0.4rem' }}
                            value={editSmall}
                            onChange={(e) => setEditSmall(e.target.value)}
                            disabled={!editLarge}
                          >
                            <option value="">소분류</option>
                            {editSmallList.map(s => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </td>
                        <td>
                          <input 
                            type="text" 
                            className="input-field" 
                            style={{ padding: '0.4rem' }}
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                          />
                        </td>
                        <td>
                          <input 
                            type="text" 
                            className="input-field" 
                            style={{ padding: '0.4rem', textAlign: 'right', fontWeight: 'bold' }}
                            value={editAmountText}
                            onChange={handleEditAmountChange}
                          />
                        </td>
                        <td style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {entry.is_card === 1 ? '💳 신용카드' : '💵 현금/기타'}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                            <button 
                              className="btn btn-primary" 
                              style={{ padding: '0.4rem' }}
                              onClick={(e) => handleRequestSave(e, entry)}
                            >
                              <Check size={14} />
                            </button>
                            <button 
                              className="btn btn-secondary" 
                              style={{ padding: '0.4rem' }}
                              onClick={cancelInlineEdit}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={entry.id}>
                      <td>
                        <span className={`badge badge-${entry.type === 'income' ? 'income' : 'expense'}`}>
                          {entry.type === 'income' ? '수익' : '지출'}
                        </span>
                      </td>
                      <td>{entry.large}</td>
                      <td>{entry.small}</td>
                      <td>{entry.description || '-'}</td>
                      <td className={entry.type === 'income' ? 'amount-income' : 'amount-expense'} style={{ textAlign: 'right', fontWeight: 'bold' }}>
                        {entry.type === 'income' ? '+' : '-'}{entry.amount.toLocaleString()}원
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        {entry.fixed_expense_id ? (
                          <span style={{ color: 'var(--accent-warning)', fontWeight: 600 }}>🔄 고정지출</span>
                        ) : entry.is_card === 1 ? (
                          <span style={{ color: 'var(--accent-primary)' }}>💳 {entry.card_name}</span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>💵 현금/기타</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                          <button 
                            className="btn btn-secondary" 
                            style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }}
                            onClick={() => startInlineEdit(entry)}
                          >
                            <Edit2 size={12} />
                            수정
                          </button>
                          <button 
                            className="btn btn-danger" 
                            style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }}
                            onClick={() => handleDeleteEntry(entry.id)}
                          >
                            <Trash2 size={12} />
                            삭제
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h3 className="modal-title">수정 변경 사항 확인</h3>
              <button className="modal-close" onClick={() => setShowConfirmModal(false)}>×</button>
            </div>
            
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', color: 'var(--accent-warning)', marginBottom: '0.5rem' }}>
                <ShieldAlert size={20} style={{ flexShrink: 0 }} />
                <span style={{ fontSize: '0.8125rem', fontWeight: 600 }}>정말 거래 내역 변경을 확정하시겠습니까?</span>
              </div>
              
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', backgroundColor: 'rgba(0,0,0,0.2)', padding: '0.75rem', borderRadius: '8px' }}>
                <div>• 분류: {confirmPayload.large} &gt; {confirmPayload.small}</div>
                <div>• 내용: {confirmPayload.description || '-'}</div>
                <div>• 금액: <strong style={{ color: confirmPayload.type === 'income' ? 'var(--accent-income)' : 'var(--accent-expense)' }}>{confirmPayload.amount.toLocaleString()}원</strong></div>
              </div>
              
              <p style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                * 고정 지출 내역이나 카드 거래를 수정하여도, 원본 마스터 설정 데이터(Fixed Expense 규칙 혹은 카드 정산 메커니즘)에는 영향을 미치지 않고 오직 이 거래 내역 자체만 개별적으로 수정 적용됩니다.
              </p>
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowConfirmModal(false)}>취소</button>
              <button className="btn btn-primary" onClick={handleConfirmSave}>수정 최종 반영</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
