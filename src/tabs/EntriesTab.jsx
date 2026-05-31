import React, { useState, useEffect } from 'react';
import { FileText, Trash2, Calendar as CalIcon, PlusCircle, CheckCircle, ListPlus, XCircle, Plus, Trash } from 'lucide-react';

export default function EntriesTab({ showToast }) {
  const [categories, setCategories] = useState([]);
  const [cards, setCards] = useState([]);
  const [entries, setEntries] = useState([]);
  const [drafts, setDrafts] = useState([]);

  // Multi-row form state
  const [rows, setRows] = useState([
    {
      id: Date.now() + '-0',
      date: new Date().toISOString().split('T')[0],
      type: 'expense',
      large: '',
      small: '',
      description: '',
      amountText: '',
      amountVal: 0,
      isCard: false,
      cardId: '',
      installmentMonths: 1
    }
  ]);

  const fetchData = async () => {
    try {
      const catRes = await fetch('/api/categories');
      const cats = await catRes.json();
      setCategories(cats);

      const cardRes = await fetch('/api/cards');
      const cardList = await cardRes.json();
      setCards(cardList);

      const entRes = await fetch('/api/entries');
      const entList = await entRes.json();
      setEntries(entList);
    } catch (err) {
      showToast('데이터 로딩 실패: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Handle row values change
  const handleUpdateRow = (id, field, value) => {
    setRows(prev => prev.map(r => {
      if (r.id !== id) return r;

      const updated = { ...r, [field]: value };

      // Cascading reset and auto-select logic
      if (field === 'type') {
        updated.large = '';
        updated.small = '';
        updated.isCard = false;
        updated.cardId = '';
        updated.installmentMonths = 1;
      } else if (field === 'large') {
        updated.small = '';
        // If there's only 1 small category for this type & large, auto-select it
        const filteredSmalls = [
          ...new Set(
            categories
              .filter(c => c.type === updated.type && c.large === value)
              .map(c => c.small)
          )
        ];
        if (filteredSmalls.length === 1) {
          updated.small = filteredSmalls[0];
        }
      } else if (field === 'amountText') {
        const rawVal = value.replace(/,/g, '');
        if (rawVal === '') {
          updated.amountText = '';
          updated.amountVal = 0;
        } else if (/^\d+$/.test(rawVal)) {
          const num = parseInt(rawVal, 10);
          updated.amountVal = num;
          updated.amountText = num.toLocaleString('ko-KR');
        }
      } else if (field === 'paymentMethod') {
        // value can be 'cash' or a card ID (string)
        if (value === 'cash' || !value) {
          updated.isCard = false;
          updated.cardId = '';
          updated.installmentMonths = 1;
        } else {
          updated.isCard = true;
          updated.cardId = value;
        }
      }

      return updated;
    }));
  };

  // Add a new row, copying date and type from previous row if possible
  const handleAddRow = () => {
    const lastRow = rows[rows.length - 1];
    setRows(prev => [
      ...prev,
      {
        id: Date.now() + '-' + prev.length,
        date: lastRow ? lastRow.date : new Date().toISOString().split('T')[0],
        type: lastRow ? lastRow.type : 'expense',
        large: '',
        small: '',
        description: '',
        amountText: '',
        amountVal: 0,
        isCard: false,
        cardId: '',
        installmentMonths: 1
      }
    ]);
  };

  // Remove a row
  const handleRemoveRow = (id) => {
    if (rows.length === 1) {
      showToast('최소 한 개의 입력 행이 필요합니다.', 'warning');
      return;
    }
    setRows(prev => prev.filter(r => r.id !== id));
  };

  // Bulk add to drafts
  const handleAddRowsToDrafts = (e) => {
    if (e) e.preventDefault();

    // Validate all rows
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.large) {
        showToast(`${i + 1}번째 행의 대분류를 선택해 주세요.`, 'warning');
        return;
      }
      if (r.amountVal <= 0) {
        showToast(`${i + 1}번째 행의 금액은 0보다 커야 합니다.`, 'warning');
        return;
      }
      if (r.isCard && !r.cardId) {
        showToast(`${i + 1}번째 행의 결제 카드를 선택해 주세요.`, 'warning');
        return;
      }
    }

    const newDrafts = rows.map(r => {
      const cardObj = cards.find(c => c.id === parseInt(r.cardId, 10));
      return {
        tempId: Date.now() + Math.random().toString(36).substr(2, 9),
        date: r.date,
        type: r.type,
        large: r.large,
        small: r.small || '미분류',
        description: r.description.trim(),
        amount: r.amountVal,
        is_card: r.isCard ? 1 : 0,
        card_id: r.isCard ? parseInt(r.cardId, 10) : null,
        card_name: r.isCard && cardObj ? cardObj.name : '',
        installment_months: r.isCard ? parseInt(r.installmentMonths, 10) || 1 : 1
      };
    });

    setDrafts(prev => [...prev, ...newDrafts]);
    showToast(`총 ${rows.length}건의 거래 내역이 대기열에 추가되었습니다.`, 'success');

    // Reset rows to 1 empty row
    setRows([
      {
        id: Date.now() + '-0',
        date: new Date().toISOString().split('T')[0],
        type: 'expense',
        large: '',
        small: '',
        description: '',
        amountText: '',
        amountVal: 0,
        isCard: false,
        cardId: '',
        installmentMonths: 1
      }
    ]);
  };

  // Bulk save directly to database
  const handleSaveBulk = async () => {
    const targetData = drafts.length > 0 ? drafts : null;
    const isDraftSave = !!targetData;

    // If saving direct from the form rows
    const dataToSave = targetData || rows.map(r => {
      return {
        date: r.date,
        type: r.type,
        large: r.large,
        small: r.small || '미분류',
        description: r.description.trim(),
        amount: r.amountVal,
        is_card: r.isCard ? 1 : 0,
        card_id: r.isCard ? parseInt(r.cardId, 10) : null,
        installment_months: r.isCard ? parseInt(r.installmentMonths, 10) || 1 : 1
      };
    });

    // Validate if direct saving from rows
    if (!isDraftSave) {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r.large) {
          showToast(`${i + 1}번째 행의 대분류를 선택해 주세요.`, 'warning');
          return;
        }
        if (r.amountVal <= 0) {
          showToast(`${i + 1}번째 행의 금액은 0보다 커야 합니다.`, 'warning');
          return;
        }
        if (r.isCard && !r.cardId) {
          showToast(`${i + 1}번째 행의 결제 카드를 선택해 주세요.`, 'warning');
          return;
        }
      }
    }

    try {
      const res = await fetch('/api/entries/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: dataToSave })
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error);

      showToast(`총 ${dataToSave.length}건의 거래가 일괄 등록되었습니다.`, 'success');
      
      if (isDraftSave) {
        setDrafts([]);
      } else {
        // Reset rows
        setRows([
          {
            id: Date.now() + '-0',
            date: new Date().toISOString().split('T')[0],
            type: 'expense',
            large: '',
            small: '',
            description: '',
            amountText: '',
            amountVal: 0,
            isCard: false,
            cardId: '',
            installmentMonths: 1
          }
        ]);
      }
      fetchData();
    } catch (err) {
      showToast('일괄 등록 실패: ' + err.message, 'error');
    }
  };

  // Remove single draft item
  const handleRemoveDraft = (tempId) => {
    setDrafts(prev => prev.filter(d => d.tempId !== tempId));
  };

  // Delete transaction from database
  const handleDelete = async (id) => {
    if (!window.confirm('이 거래 내역을 삭제하시겠습니까?')) return;
    try {
      const res = await fetch(`/api/entries/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error);
      }
      showToast('거래 내역이 삭제되었습니다.', 'success');
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div>
      <div className="tab-header">
        <div>
          <h1 className="tab-title">수익/소비내역 다중 입력 (Entries)</h1>
          <p className="tab-subtitle">여러 거래 내역을 동시에 행을 늘려가며 엑셀처럼 빠르게 작성하고, 일괄 등록하거나 대기열에 담아둘 수 있습니다.</p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        
        {/* Top Section: Multi-row Input Form */}
        <div className="glass-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <h2 className="stat-label" style={{ fontSize: '1rem', color: 'var(--text-primary)' }}>
              거래 정보 다중 입력
            </h2>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn btn-secondary" onClick={handleAddRow} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
                <Plus size={14} style={{ marginRight: '4px' }} />
                행 추가
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleAddRowsToDrafts} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
                <ListPlus size={14} style={{ marginRight: '4px' }} />
                대기열 추가
              </button>
              <button type="button" className="btn btn-primary" onClick={() => handleSaveBulk()} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
                <CheckCircle size={14} style={{ marginRight: '4px' }} />
                즉시 일괄 저장
              </button>
            </div>
          </div>

          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table className="base-table" style={{ minWidth: '1000px' }}>
              <thead>
                <tr>
                  <th style={{ width: '40px', textAlign: 'center' }}>#</th>
                  <th style={{ width: '130px' }}>날짜</th>
                  <th style={{ width: '90px' }}>구분</th>
                  <th style={{ width: '135px' }}>대분류</th>
                  <th style={{ width: '135px' }}>소분류</th>
                  <th>상세 내역</th>
                  <th style={{ width: '130px' }}>금액 (원)</th>
                  <th style={{ width: '160px' }}>결제 방법</th>
                  <th style={{ width: '80px' }}>할부 (개월)</th>
                  <th style={{ width: '50px', textAlign: 'center' }}>삭제</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => {
                  // Compute options for this row
                  const filteredCats = categories.filter(c => c.type === row.type);
                  const largeOptions = [...new Set(filteredCats.map(c => c.large))].filter(l => l !== '미분류');

                  const smallOptions = row.large
                    ? [...new Set(filteredCats.filter(c => c.large === row.large).map(c => c.small))].filter(s => s !== '미분류')
                    : [];

                  return (
                    <tr key={row.id}>
                      <td style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600 }}>
                        {idx + 1}
                      </td>
                      <td>
                        <input 
                          type="date"
                          className="input-field"
                          value={row.date}
                          onChange={(e) => handleUpdateRow(row.id, 'date', e.target.value)}
                          required
                          style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                        />
                      </td>
                      <td>
                        <select
                          className="input-field"
                          value={row.type}
                          onChange={(e) => handleUpdateRow(row.id, 'type', e.target.value)}
                          style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                        >
                          <option value="expense">지출</option>
                          <option value="income">수입</option>
                        </select>
                      </td>
                      <td>
                        <select
                          className="input-field"
                          value={row.large}
                          onChange={(e) => handleUpdateRow(row.id, 'large', e.target.value)}
                          required
                          style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                        >
                          <option value="">-- 대분류 --</option>
                          {largeOptions.map(l => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </td>
                      <td>
                        <select
                          className="input-field"
                          value={row.small}
                          onChange={(e) => handleUpdateRow(row.id, 'small', e.target.value)}
                          disabled={!row.large}
                          style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                        >
                          <option value="">-- 소분류 --</option>
                          {smallOptions.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </td>
                      <td>
                        <input 
                          type="text"
                          className="input-field"
                          placeholder="상세 내역 입력"
                          value={row.description}
                          onChange={(e) => handleUpdateRow(row.id, 'description', e.target.value)}
                          style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                        />
                      </td>
                      <td>
                        <input 
                          type="text"
                          className="input-field"
                          placeholder="0"
                          value={row.amountText}
                          onChange={(e) => handleUpdateRow(row.id, 'amountText', e.target.value)}
                          required
                          style={{ textAlign: 'right', fontWeight: 'bold', padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                        />
                      </td>
                      <td>
                        {row.type === 'expense' ? (
                          <select
                            className="input-field"
                            value={row.isCard ? row.cardId : 'cash'}
                            onChange={(e) => handleUpdateRow(row.id, 'paymentMethod', e.target.value)}
                            style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                          >
                            <option value="cash">💵 현금/기타</option>
                            {cards.map(c => (
                              <option key={c.id} value={c.id.toString()}>💳 {c.name}</option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'inline-block', padding: '0.25rem 0.5rem' }}>💵 현금/기타</span>
                        )}
                      </td>
                      <td>
                        {row.type === 'expense' && row.isCard ? (
                          <input 
                            type="number"
                            className="input-field"
                            min="1"
                            max="60"
                            value={row.installmentMonths}
                            onChange={(e) => handleUpdateRow(row.id, 'installmentMonths', Math.max(1, parseInt(e.target.value, 10) || 1))}
                            style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', height: '30px', margin: 0 }}
                          />
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'inline-block', padding: '0.25rem 0.5rem', textAlign: 'center', width: '100%' }}>-</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <Trash 
                          size={16} 
                          className="amount-expense" 
                          style={{ cursor: 'pointer', opacity: rows.length === 1 ? 0.3 : 1 }}
                          onClick={() => rows.length > 1 && handleRemoveRow(row.id)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Middle Section: Drafts Queue (Full Width) */}
        <div className="glass-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h2 className="stat-label" style={{ fontSize: '1rem', color: 'var(--text-primary)' }}>
              등록 대기 목록 (Drafts)
            </h2>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button 
                type="button" 
                className="btn btn-danger" 
                onClick={() => setDrafts([])} 
                disabled={drafts.length === 0}
                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
              >
                전체 취소
              </button>
              <button 
                type="button" 
                className="btn btn-success" 
                onClick={handleSaveBulk} 
                disabled={drafts.length === 0}
                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
              >
                대기열 일괄 등록 ({drafts.length}건)
              </button>
            </div>
          </div>

          <div className="table-container" style={{ maxHeight: '350px', overflowY: 'auto' }}>
            <table className="base-table">
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>구분</th>
                  <th>분류 계층</th>
                  <th>내역</th>
                  <th style={{ textAlign: 'right' }}>금액</th>
                  <th>결제 방법</th>
                  <th style={{ width: '50px', textAlign: 'center' }}>취소</th>
                </tr>
              </thead>
              <tbody>
                {drafts.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                      대기 중인 입력 내역이 없습니다.<br />상단 폼에서 거래 정보를 입력한 뒤 [대기열 추가] 버튼을 눌러보세요.
                    </td>
                  </tr>
                ) : (
                  drafts.map((d) => (
                    <tr key={d.tempId}>
                      <td style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{d.date}</td>
                      <td>
                        <span className={`badge badge-${d.type === 'income' ? 'income' : 'expense'}`}>
                          {d.type === 'income' ? '수익' : '지출'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {d.large} &gt; {d.small}
                      </td>
                      <td>{d.description || '-'}</td>
                      <td className={d.type === 'income' ? 'amount-income' : 'amount-expense'} style={{ textAlign: 'right', fontWeight: 'bold' }}>
                        {d.type === 'income' ? '+' : '-'}{d.amount.toLocaleString('ko-KR')}원
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        {d.is_card === 1 ? (
                          <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>
                            💳 {d.card_name || '카드'} {d.installment_months > 1 ? `(${d.installment_months}개월 할부)` : '(일시불)'}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>💵 현금/기타</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <XCircle 
                          size={16} 
                          style={{ cursor: 'pointer', color: 'var(--accent-expense)' }}
                          onClick={() => handleRemoveDraft(d.tempId)} 
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom Section: Recent Completed Entries (Full Width) */}
        <div className="glass-card">
          <h2 className="stat-label" style={{ marginBottom: '1rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
            최근 입력된 내역 (최근 50건)
          </h2>
          
          <div className="table-container" style={{ maxHeight: '400px', overflowY: 'auto' }}>
            <table className="base-table">
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>구분</th>
                  <th>분류 계층</th>
                  <th>내역</th>
                  <th style={{ textAlign: 'right' }}>금액</th>
                  <th>결제 방법</th>
                  <th style={{ width: '50px', textAlign: 'center' }}>삭제</th>
                </tr>
              </thead>
              <tbody>
                {entries.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                      최근 입력된 입출금 내역이 없습니다.
                    </td>
                  </tr>
                ) : (
                  entries.slice(0, 50).map(entry => (
                    <tr key={entry.id}>
                      <td style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{entry.date}</td>
                      <td>
                        <span className={`badge badge-${entry.type === 'income' ? 'income' : 'expense'}`}>
                          {entry.type === 'income' ? '수익' : '지출'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {entry.large} &gt; {entry.small}
                      </td>
                      <td>{entry.description || '-'}</td>
                      <td className={entry.type === 'income' ? 'amount-income' : 'amount-expense'} style={{ textAlign: 'right' }}>
                        {entry.type === 'income' ? '+' : '-'}{entry.amount.toLocaleString('ko-KR')}원
                      </td>
                      <td style={{ fontSize: '0.75rem' }}>
                        {entry.fixed_expense_id ? (
                          <span style={{ color: 'var(--accent-warning)', fontWeight: 600 }}>🔄 고정지출</span>
                        ) : entry.is_card === 1 ? (
                          <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>
                            💳 {entry.card_name || '카드'} {entry.installment_months > 1 ? `(${entry.installment_months}개월 할부)` : '(일시불)'}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>💵 현금/기타</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <Trash2 
                          size={16} 
                          className="amount-expense" 
                          style={{ cursor: 'pointer' }}
                          onClick={() => handleDelete(entry.id)} 
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
}
