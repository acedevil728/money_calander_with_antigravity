import React, { useState, useEffect } from 'react';
import { Clock, Plus, Trash2, Edit3, Calendar } from 'lucide-react';

export default function FixedExpenseTab({ showToast }) {
  const [fixedExpenses, setFixedExpenses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null); // null if adding

  // Form Fields
  const [large, setLarge] = useState('');
  const [small, setSmall] = useState('');
  const [description, setDescription] = useState('');
  
  const [amountText, setAmountText] = useState('');
  const [amountVal, setAmountVal] = useState(0);

  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState('');
  const [paymentDay, setPaymentDay] = useState(1);

  // Cascading Category Lists
  const [largeList, setLargeList] = useState([]);
  const [smallList, setSmallList] = useState([]);

  const fetchData = async () => {
    try {
      const feRes = await fetch('/api/fixed-expenses');
      const feData = await feRes.json();
      setFixedExpenses(feData);

      const catRes = await fetch('/api/categories');
      const cats = await catRes.json();
      setCategories(cats);
    } catch (err) {
      showToast('고정 지출 데이터를 불러오는데 실패했습니다: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Update Cascades (Fixed to Expense type)
  useEffect(() => {
    const filtered = categories.filter(c => c.type === 'expense');
    const uniques = [...new Set(filtered.map(c => c.large))];
    setLargeList(uniques);
  }, [categories]);

  useEffect(() => {
    if (!large) {
      setSmallList([]);
      setSmall('');
      return;
    }
    const filtered = categories.filter(c => c.type === 'expense' && c.large === large);
    const uniques = [...new Set(filtered.map(c => c.small))];
    setSmallList(uniques);
    setSmall('');

    if (uniques.length === 1) setSmall(uniques[0]);
  }, [large, categories]);

  // Handle Amount Formatting
  const handleAmountChange = (e) => {
    const rawVal = e.target.value.replace(/,/g, '');
    if (rawVal === '') {
      setAmountText('');
      setAmountVal(0);
      return;
    }
    if (/^\d+$/.test(rawVal)) {
      const num = parseInt(rawVal, 10);
      setAmountVal(num);
      setAmountText(num.toLocaleString('ko-KR'));
    }
  };

  const openAddModal = () => {
    setEditingExpense(null);
    setLarge('');
    setSmall('');
    setDescription('');
    setAmountText('');
    setAmountVal(0);
    setStartDate(new Date().toISOString().split('T')[0]);
    setEndDate('');
    setPaymentDay(1);
    setIsModalOpen(true);
  };

  const openEditModal = (fe) => {
    setEditingExpense(fe);
    setLarge(fe.large);
    setSmall(fe.small);
    setDescription(fe.description || '');
    setAmountVal(fe.amount);
    setAmountText(fe.amount.toLocaleString('ko-KR'));
    setStartDate(fe.start_date);
    setEndDate(fe.end_date || '');
    setPaymentDay(fe.payment_day);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!large || !small) {
      showToast('대분류, 소분류 카테고리를 모두 올바르게 선택해 주세요.', 'warning');
      return;
    }

    if (amountVal <= 0) {
      showToast('금액은 0보다 큰 양수만 가능합니다.', 'warning');
      return;
    }

    const payDay = parseInt(paymentDay, 10);
    if (payDay < 1 || payDay > 31) {
      showToast('지출 날짜는 1일부터 31일까지 입력 가능합니다.', 'warning');
      return;
    }

    const payload = {
      large,
      small,
      description: description.trim(),
      amount: amountVal,
      start_date: startDate,
      end_date: endDate || null,
      payment_day: payDay
    };

    try {
      const url = editingExpense ? `/api/fixed-expenses/${editingExpense.id}` : '/api/fixed-expenses';
      const method = editingExpense ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      showToast(
        editingExpense ? '고정 지출 규칙이 수정되었으며 관련 내역이 갱신되었습니다.' : '고정 지출 등록 및 과거 월 소급 적용이 완료되었습니다.',
        'success'
      );
      setIsModalOpen(false);
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('경고: 고정 지출을 삭제하면 이미 시스템에 자동으로 생성되었던 과거와 이번 달의 모든 관련 소비 내역도 전부 자동 삭제됩니다. 정말 삭제하시겠습니까?')) return;
    try {
      const res = await fetch(`/api/fixed-expenses/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error);
      }
      showToast('고정 지출 및 관련 자동 생성 내역들이 모두 삭제되었습니다.', 'success');
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div>
      <div className="tab-header">
        <div>
          <h1 className="tab-title">고정 지출 관리 (Fixed Expenses)</h1>
          <p className="tab-subtitle">매월 고정적으로 나가는 지출 항목(공과금, 구독료, 적금 등)을 관리하고 자동 등록 규칙을 지정합니다.</p>
        </div>
        <button className="btn btn-primary" onClick={openAddModal}>
          <Plus size={16} />
          고정지출 추가
        </button>
      </div>

      {/* Info Warning Alert */}
      <div className="warning-alert">
        <Clock size={18} className="warning-icon" />
        <span>
          <strong>고정 지출 자동 등록 메커니즘:</strong> 본 시스템은 크론(Cron) 스케줄러 대신, 사용자가 매월 새로운 달에 웹 사이트에 최초로 접속할 때 트리거가 작동하여 당월에 발생해야 할 고정 지출을 <strong>소비 내역(Entries)에 자동 등록</strong>합니다. 또한, 등록/수정/삭제 시 과거 월에 대한 소급 적용 및 연동 삭제를 실시간으로 지원합니다.
        </span>
      </div>

      {/* List Table */}
      <div className="glass-card">
        <h2 className="stat-label" style={{ marginBottom: '1rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
          등록된 고정 지출 규칙 목록
        </h2>

        <div className="table-container">
          <table className="base-table">
            <thead>
              <tr>
                <th>분류 계층</th>
                <th>내용/설명</th>
                <th style={{ textAlign: 'right' }}>금액</th>
                <th style={{ textAlign: 'center' }}>매월 결제일</th>
                <th style={{ textAlign: 'center' }}>시작일</th>
                <th style={{ textAlign: 'center' }}>종료일</th>
                <th style={{ width: '150px', textAlign: 'center' }}>동작</th>
              </tr>
            </thead>
            <tbody>
              {fixedExpenses.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    등록된 고정 지출 항목이 없습니다.
                  </td>
                </tr>
              ) : (
                fixedExpenses.map(fe => (
                  <tr key={fe.id}>
                    <td style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      {fe.large} &gt; {fe.small}
                    </td>
                    <td style={{ fontWeight: '600' }}>{fe.description}</td>
                    <td className="amount-expense" style={{ textAlign: 'right', fontWeight: 'bold' }}>
                      {fe.amount.toLocaleString()}원
                    </td>
                    <td style={{ textAlign: 'center', fontWeight: '700', color: 'var(--accent-primary)' }}>
                      매월 {fe.payment_day}일
                    </td>
                    <td style={{ textAlign: 'center', fontSize: '0.75rem' }}>{fe.start_date}</td>
                    <td style={{ textAlign: 'center', fontSize: '0.75rem' }}>
                      {fe.end_date ? (
                        <span style={{ color: 'var(--text-secondary)' }}>{fe.end_date}</span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>만기 없음</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                        <button className="btn btn-secondary" style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }} onClick={() => openEditModal(fe)}>
                          <Edit3 size={12} />
                          수정
                        </button>
                        <button className="btn btn-danger" style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }} onClick={() => handleDelete(fe.id)}>
                          <Trash2 size={12} />
                          삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reg/Edit Modal */}
      {isModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">{editingExpense ? '고정 지출 규칙 수정' : '고정 지출 자동 등록 추가'}</h3>
              <button className="modal-close" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            
            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                
                {/* Cascade Category Fields */}
                <div className="form-group">
                  <label className="form-label">대분류</label>
                  <select 
                    className="input-field" 
                    value={large}
                    onChange={(e) => setLarge(e.target.value)}
                    required
                  >
                    <option value="">-- 대분류 선택 --</option>
                    {largeList.map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">소분류</label>
                  <select 
                    className="input-field"
                    value={small}
                    onChange={(e) => setSmall(e.target.value)}
                    disabled={!large}
                    required
                  >
                    <option value="">-- 소분류 선택 --</option>
                    {smallList.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">내용/설명</label>
                    <input 
                      type="text" 
                      className="input-field" 
                      placeholder="예: 월세 납부, 유튜브 프리미엄" 
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">금액 (원)</label>
                    <input 
                      type="text" 
                      className="input-field"
                      placeholder="0"
                      value={amountText}
                      onChange={handleAmountChange}
                      required
                      style={{ textAlign: 'right', fontWeight: 'bold' }}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">매월 지출 약정일 (일)</label>
                  <input 
                    type="number" 
                    className="input-field" 
                    min="1" 
                    max="31" 
                    value={paymentDay}
                    onChange={(e) => setPaymentDay(Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1)))}
                    required
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">시작 월/일 (Start Date)</label>
                    <input 
                      type="date" 
                      className="input-field" 
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">종료 월/일 (End Date - 선택)</label>
                    <input 
                      type="date" 
                      className="input-field" 
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="warning-alert" style={{ margin: 0 }}>
                  <span className="warning-icon">⚠️</span>
                  <span style={{ fontSize: '0.75rem' }}>
                    * 시작일이 이미 지난 과거 월인 경우, 등록과 동시에 지나간 모든 과거 달의 해당 일자 소비 내역에 자동으로 즉각 소급 생성(소급 적용) 처리됩니다.
                  </span>
                </div>

              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>취소</button>
                <button type="submit" className="btn btn-primary">{editingExpense ? '수정 저장' : '등록 확정'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
