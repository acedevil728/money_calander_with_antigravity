import React, { useState, useEffect } from 'react';
import { PiggyBank, Plus, Trash2, ArrowUpRight, HelpCircle, Archive } from 'lucide-react';

export default function SavingsTab({ showToast }) {
  const [savingsList, setSavingsList] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form Fields
  const [type, setType] = useState('savings'); // savings(적금) or deposit(예금)
  const [name, setName] = useState('');
  const [amountVal, setAmountVal] = useState(0);
  const [amountText, setAmountText] = useState('');
  const [interestRate, setInterestRate] = useState(5.0);
  const [periodMonths, setPeriodMonths] = useState(12);
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [initialBalanceVal, setInitialBalanceVal] = useState(0);
  const [initialBalanceText, setInitialBalanceText] = useState('');
  const [paymentDay, setPaymentDay] = useState(new Date().getDate());
  const [excludeTotal, setExcludeTotal] = useState(false);

  useEffect(() => {
    if (startDate) {
      const parts = startDate.split('-');
      if (parts.length === 3) {
        setPaymentDay(parseInt(parts[2], 10));
      }
    }
  }, [startDate]);

  const fetchSavings = async () => {
    try {
      const res = await fetch('/api/savings');
      const data = await res.json();
      setSavingsList(data);
    } catch (err) {
      showToast('저축 데이터를 불러오지 못했습니다: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    fetchSavings();
  }, []);

  const openAddModal = () => {
    setName('');
    setAmountText('');
    setAmountVal(0);
    setInitialBalanceVal(0);
    setInitialBalanceText('');
    setInterestRate(5.0);
    setPeriodMonths(12);
    setStartDate(new Date().toISOString().split('T')[0]);
    const today = new Date();
    setPaymentDay(today.getDate());
    setExcludeTotal(false);
    setIsModalOpen(true);
  };

  const handleInitialBalanceChange = (e) => {
    const rawVal = e.target.value.replace(/,/g, '');
    if (rawVal === '') {
      setInitialBalanceText('');
      setInitialBalanceVal(0);
      return;
    }
    if (/^\d+$/.test(rawVal)) {
      const num = parseInt(rawVal, 10);
      setInitialBalanceVal(num);
      setInitialBalanceText(num.toLocaleString('ko-KR'));
    }
  };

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

  // --- CALCULATION HELPERS ---
  
  // Calculate Maturity Date (KST)
  const calculateMaturityDate = (startStr, months) => {
    const parts = startStr.split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);

    const maturityDate = new Date(y, m - 1 + months, d);
    
    // Format YYYY-MM-DD
    const my = maturityDate.getFullYear();
    const mm = String(maturityDate.getMonth() + 1).padStart(2, '0');
    const md = String(maturityDate.getDate()).padStart(2, '0');
    return `${my}-${mm}-${md}`;
  };

  // Calculate Maturity Total (Before Tax)
  const calculateMaturityAmount = (item) => {
    const rate = item.interest_rate / 100;
    const P = item.amount;
    const N = item.period_months;
    const initial = item.initial_balance || 0;

    if (item.type === 'deposit') {
      // 예금: (Principal + Initial) * (1 + rate * N / 12)
      const totalPrincipal = P + initial;
      const interest = totalPrincipal * rate * (N / 12);
      return Math.round(totalPrincipal + interest);
    } else {
      // 적금: (Monthly * N + Initial) + (Monthly * (rate / 12) * (N * (N + 1) / 2) + Initial * rate * N / 12)
      const principal = (P * N) + initial;
      const savingsInterest = P * (rate / 12) * ((N * (N + 1)) / 2);
      const initialInterest = initial * rate * (N / 12);
      return Math.round(principal + savingsInterest + initialInterest);
    }
  };

  // Calculate Current Saved Amount
  const calculateCurrentSaved = (item) => {
    const today = new Date();
    const start = new Date(item.start_date);
    const initial = item.initial_balance || 0;
    
    if (today < start) return initial; // Future starts

    if (item.type === 'deposit') {
      return initial + item.amount; // 예금은 처음부터 전액 예치
    } else {
      // 적금: 월 적립금 * 경과 개월 수 + 초기금
      let monthsDiff = (today.getFullYear() - start.getFullYear()) * 12 + (today.getMonth() - start.getMonth());
      const pDay = item.payment_day || start.getDate();
      const todayDay = today.getDate();
      
      let elapsedPayments = monthsDiff + (todayDay >= pDay ? 1 : 0);
      elapsedPayments = Math.max(1, Math.min(item.period_months, elapsedPayments));
      
      return initial + (item.amount * elapsedPayments);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();

    if (!name.trim()) {
      showToast('상품명을 입력하십시오.', 'warning');
      return;
    }

    if (amountVal <= 0) {
      showToast('금액을 올바르게 입력하십시오.', 'warning');
      return;
    }

    const payload = {
      type,
      name: name.trim(),
      amount: amountVal,
      interest_rate: parseFloat(interestRate),
      period_months: parseInt(periodMonths, 10),
      start_date: startDate,
      initial_balance: initialBalanceVal,
      payment_day: type === 'savings' ? parseInt(paymentDay, 10) : new Date(startDate).getDate(),
      exclude_total: excludeTotal ? 1 : 0,
      status: 'active'
    };

    try {
      const res = await fetch('/api/savings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      showToast('저축 상품이 등록되었습니다.', 'success');
      setIsModalOpen(false);
      fetchSavings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Toggle status between active / closed
  const toggleStatus = async (item) => {
    const newStatus = item.status === 'active' ? 'closed' : 'active';
    try {
      const res = await fetch(`/api/savings/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...item,
          status: newStatus
        })
      });
      if (!res.ok) throw new Error('상태 업데이트 실패');
      showToast(newStatus === 'closed' ? '만기 상품이 해지/완료 처리되었습니다.' : '저축 상품이 활성화 상태로 복원되었습니다.', 'success');
      fetchSavings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('정말 이 저축 상품을 리스트에서 영구 삭제하시겠습니까?')) return;
    try {
      const res = await fetch(`/api/savings/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('삭제 실패');
      showToast('저축 상품이 삭제되었습니다.', 'success');
      fetchSavings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Calculate bottom assets sum
  const calculateTotalAssets = () => {
    const todayStr = new Date().toISOString().split('T')[0];
    let sum = 0;

    savingsList.forEach(item => {
      // Exclude check
      if (item.exclude_total === 1 || item.status === 'closed') {
        return;
      }
      
      const maturityDateStr = calculateMaturityDate(item.start_date, item.period_months);
      
      if (todayStr >= maturityDateStr) {
        // 만기 지남 -> 만기 예상 금액
        sum += calculateMaturityAmount(item);
      } else {
        // 유지 중 -> 현재까지 납입액
        sum += calculateCurrentSaved(item);
      }
    });

    return sum;
  };

  const totalAssets = calculateTotalAssets();

  return (
    <div>
      <div className="tab-header">
        <div>
          <h1 className="tab-title">저축/자산 관리 (Savings)</h1>
          <p className="tab-subtitle">예적금 상품의 적립 상태, 만기일 및 이자를 실시간 모니터링하여 가계 자산의 추이를 파악합니다.</p>
        </div>
        
        <button className="btn btn-primary" onClick={openAddModal}>
          <Plus size={16} />
          저축 상품 추가
        </button>
      </div>

      {/* Grid List */}
      {savingsList.length === 0 ? (
        <div className="glass-card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
          <PiggyBank size={48} style={{ marginBottom: '1rem', opacity: 0.5 }} />
          <p>등록된 예적금 자산이 없습니다. 상단 [저축 상품 추가]를 통해 첫 자산을 기록하십시오.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          
          <div className="grid-cols-2">
            {savingsList.map(item => {
              const maturityDateStr = calculateMaturityDate(item.start_date, item.period_months);
              const currentSaved = calculateCurrentSaved(item);
              const maturityAmt = calculateMaturityAmount(item);
              const todayStr = new Date().toISOString().split('T')[0];
              const isMatured = todayStr >= maturityDateStr;
              
              return (
                <div 
                  key={item.id} 
                  className={`glass-card`} 
                  style={{ 
                    opacity: item.status === 'closed' ? 0.5 : 1, 
                    borderLeft: item.status === 'closed' 
                      ? '4px solid var(--text-muted)' 
                      : item.type === 'deposit' 
                        ? '4px solid var(--accent-info)' 
                        : '4px solid var(--accent-primary)' 
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span className={`badge ${item.type === 'deposit' ? 'badge-indigo' : 'badge-income'}`} style={{ backgroundColor: item.type === 'deposit' ? 'var(--accent-info-bg)' : 'var(--accent-income-bg)', color: item.type === 'deposit' ? 'var(--accent-info)' : 'var(--accent-income)' }}>
                          {item.type === 'deposit' ? '정기예금' : '정기적금'}
                        </span>
                        {item.exclude_total === 1 && (
                          <span className="badge badge-expense" style={{ fontSize: '0.625rem' }}>자산 제외됨</span>
                        )}
                        {item.status === 'closed' && (
                          <span className="badge" style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-muted)', fontSize: '0.625rem' }}>해지/완료</span>
                        )}
                      </div>
                      <h3 style={{ fontWeight: '700', fontSize: '1.125rem', marginTop: '0.5rem' }}>{item.name}</h3>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button 
                        className="btn btn-secondary" 
                        style={{ padding: '0.35rem 0.5rem', fontSize: '0.7rem' }} 
                        onClick={() => toggleStatus(item)}
                        title={item.status === 'active' ? '해지/완료 상태로 전환' : '활성 자산으로 복원'}
                      >
                        <Archive size={12} />
                        {item.status === 'active' ? '해지완료' : '복원'}
                      </button>
                      <button className="btn btn-danger" style={{ padding: '0.35rem 0.5rem', fontSize: '0.7rem' }} onClick={() => handleDelete(item.id)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  <div className="grid-cols-2" style={{ gap: '1rem', marginBottom: '1rem' }}>
                    <div style={{ backgroundColor: 'rgba(0,0,0,0.15)', padding: '0.625rem', borderRadius: '8px' }}>
                      <div className="stat-label" style={{ fontSize: '0.625rem' }}>현재 적립액</div>
                      <div style={{ fontSize: '1rem', fontWeight: '700' }}>
                        {currentSaved.toLocaleString()}원
                      </div>
                      <div style={{ fontSize: '0.625rem', color: 'var(--text-secondary)' }}>
                        {item.type === 'savings' ? `납입: ${item.amount.toLocaleString()}원/월` : '예치원금'}
                      </div>
                    </div>

                    <div style={{ backgroundColor: 'rgba(0,0,0,0.15)', padding: '0.625rem', borderRadius: '8px' }}>
                      <div className="stat-label" style={{ fontSize: '0.625rem' }}>만기 예상 수령액</div>
                      <div style={{ fontSize: '1rem', fontWeight: '700', color: 'var(--accent-income)' }}>
                        {maturityAmt.toLocaleString()}원
                      </div>
                      <div style={{ fontSize: '0.625rem', color: 'var(--text-secondary)' }}>
                        세전 (연이율 {item.interest_rate}%)
                      </div>
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.5rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    <span>📅 시작일: {item.start_date} {item.type === 'savings' && `(납입일: 매월 ${item.payment_day || new Date(item.start_date).getDate()}일)`}</span>
                    {item.initial_balance > 0 && <span>💰 초기금: {item.initial_balance.toLocaleString()}원</span>}
                    <span>
                      🏁 만기예정일: <strong style={{ color: isMatured ? 'var(--accent-income)' : 'var(--text-primary)' }}>{maturityDateStr}</strong>
                      {isMatured && <span style={{ color: 'var(--accent-income)', marginLeft: '4px' }}>(만기경과)</span>}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Total Asset Widget */}
          <div className="glass-card savings-asset-footer" style={{ borderLeft: '4px solid var(--accent-income)', background: 'linear-gradient(90deg, rgba(16, 185, 129, 0.05) 0%, rgba(0,0,0,0) 100%)' }}>
            <div>
              <div className="stat-label">가계 금융 자산 합계액 (활성 예적금 기준)</div>
              <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', fontWeight: 'normal', marginTop: '2px' }}>
                * 해지/완료 상품 및 자산 제외 체크 상품은 제외됩니다. 만기 경과 상품은 만기예상액이, 유지 중 상품은 현재 저축액이 계산 합산됩니다.
              </div>
            </div>
            <div style={{ fontSize: '1.75rem', color: 'var(--accent-income)', fontFamily: 'Outfit, sans-serif' }}>
              {totalAssets.toLocaleString()} 원
            </div>
          </div>

        </div>
      )}

      {/* Product Creation Modal */}
      {isModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">저축/예적금 상품 추가</h3>
              <button className="modal-close" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            
            <form onSubmit={handleSave}>
              <div className="modal-body">
                
                <div className="form-group">
                  <label className="form-label">상품 구분</label>
                  <div style={{ display: 'flex', gap: '1rem' }}>
                    <label className="checkbox-group">
                      <input 
                        type="radio" 
                        name="savingsType" 
                        checked={type === 'savings'} 
                        onChange={() => setType('savings')}
                        style={{ accentColor: 'var(--accent-primary)' }}
                      />
                      <span>정기적금 (매월 납입)</span>
                    </label>
                    <label className="checkbox-group">
                      <input 
                        type="radio" 
                        name="savingsType" 
                        checked={type === 'deposit'} 
                        onChange={() => setType('deposit')}
                        style={{ accentColor: 'var(--accent-info)' }}
                      />
                      <span>정기예금 (일시 목돈 예치)</span>
                    </label>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">은행 및 상품명</label>
                  <input 
                    type="text" 
                    className="input-field" 
                    placeholder="예: 청년희망적금, 카카오 26주적금, 신한 예금" 
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">
                      {type === 'savings' ? '매월 약정 납입액 (원)' : '예치 금액 (원)'}
                    </label>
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
                  <div className="form-group">
                    <label className="form-label">약정 이율 (연 %)</label>
                    <input 
                      type="number" 
                      className="input-field"
                      step="0.01"
                      min="0"
                      value={interestRate}
                      onChange={(e) => setInterestRate(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">약정 기간 (개월)</label>
                    <input 
                      type="number" 
                      className="input-field"
                      min="1"
                      value={periodMonths}
                      onChange={(e) => setPeriodMonths(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">초기금 (원)</label>
                    <input 
                      type="text" 
                      className="input-field"
                      placeholder="0"
                      value={initialBalanceText}
                      onChange={handleInitialBalanceChange}
                      style={{ textAlign: 'right', fontWeight: 'bold' }}
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">시작월/일</label>
                    <input 
                      type="date" 
                      className="input-field"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">월 납입일 (1~31일)</label>
                    <input 
                      type="number" 
                      className="input-field"
                      min="1"
                      max="31"
                      value={paymentDay}
                      onChange={(e) => setPaymentDay(Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1)))}
                      disabled={type !== 'savings'}
                      required
                    />
                  </div>
                </div>

                <div className="form-group" style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginTop: '1rem' }}>
                  <label className="checkbox-group">
                    <input 
                      type="checkbox" 
                      className="checkbox-input"
                      checked={excludeTotal}
                      onChange={(e) => setExcludeTotal(e.target.checked)}
                    />
                    <span style={{ fontSize: '0.8125rem', fontWeight: 600 }}>자산 총합 계산에서 제외</span>
                  </label>
                  <span style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '4px', paddingLeft: '1.5rem' }}>
                    * 체크 시 저축 리스트에는 유지되지만 하단 가계 금융 자산 합계 계산에서 제외됩니다. (비자금 등)
                  </span>
                </div>

              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>취소</button>
                <button type="submit" className="btn btn-primary">상품 추가</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
