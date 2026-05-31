import React, { useState, useEffect } from 'react';
import { CreditCard, Plus, Edit3, Calendar } from 'lucide-react';

export default function CardTab({ showToast }) {
  const [cards, setCards] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState(null); // null if adding new card

  // Form Fields
  const [cardName, setCardName] = useState('');
  const [closingDay, setClosingDay] = useState(15);
  const [paymentDay, setPaymentDay] = useState(25);

  const fetchCards = async () => {
    try {
      const res = await fetch('/api/cards');
      const data = await res.json();
      setCards(data);
    } catch (err) {
      showToast('카드 목록을 불러오지 못했습니다: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    fetchCards();
  }, []);

  const openAddModal = () => {
    setEditingCard(null);
    setCardName('');
    setClosingDay(15);
    setPaymentDay(25);
    setIsModalOpen(true);
  };

  const openEditModal = (card) => {
    setEditingCard(card);
    setCardName(card.name);
    setClosingDay(card.closing_day);
    setPaymentDay(card.payment_day);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!cardName.trim()) {
      showToast('카드 이름을 입력해 주세요.', 'warning');
      return;
    }

    const cDay = parseInt(closingDay, 10);
    const pDay = parseInt(paymentDay, 10);

    if (cDay >= pDay) {
      showToast('마감일은 출금일보다 항상 앞서야 합니다. (예: 마감일 15일, 출금일 25일)', 'error');
      return;
    }

    if (cDay < 1 || cDay > 31 || pDay < 1 || pDay > 31) {
      showToast('날짜는 1일에서 31일 사이로 선택해 주세요.', 'warning');
      return;
    }

    try {
      const url = editingCard ? `/api/cards/${editingCard.id}` : '/api/cards';
      const method = editingCard ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cardName.trim(), closing_day: cDay, payment_day: pDay })
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error);

      showToast(editingCard ? '카드 정보가 수정되었습니다.' : '신규 카드가 등록되었습니다.', 'success');
      setIsModalOpen(false);
      fetchCards();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Helper to format currency
  const formatKRW = (val) => {
    return Number(val || 0).toLocaleString('ko-KR') + ' 원';
  };

  return (
    <div>
      <div className="tab-header">
        <div>
          <h1 className="tab-title">카드 관리 (Credit Cards)</h1>
          <p className="tab-subtitle">신용카드를 등록하고 마감일 및 출금일별 이번 달 청구 대금을 실시간으로 조회합니다.</p>
        </div>
        <button className="btn btn-primary" onClick={openAddModal}>
          <Plus size={16} />
          카드 등록
        </button>
      </div>

      {cards.length === 0 ? (
        <div className="glass-card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
          <CreditCard size={48} style={{ marginBottom: '1rem', opacity: 0.5 }} />
          <p>등록된 신용카드가 없습니다. 우측 상단의 [카드 등록] 버튼을 눌러 카드를 추가하십시오.</p>
        </div>
      ) : (
        <div className="grid-cols-2">
          {cards.map(card => (
            <div key={card.id} className="glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '220px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <CreditCard size={20} className="amount-indigo" style={{ color: 'var(--accent-primary)' }} />
                    <span style={{ fontWeight: '700', fontSize: '1.125rem' }}>{card.name}</span>
                  </div>
                  <button className="btn btn-secondary" style={{ padding: '0.35rem 0.6rem' }} onClick={() => openEditModal(card)}>
                    <Edit3 size={14} />
                    수정
                  </button>
                </div>

                <div className="grid-cols-2" style={{ gap: '1rem', marginBottom: '1.25rem' }}>
                  <div style={{ backgroundColor: 'rgba(0, 0, 0, 0.15)', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                    <div className="stat-label" style={{ fontSize: '0.6875rem' }}>이번 달 출금 예정 금액</div>
                    <div className="stat-value" style={{ color: 'var(--accent-expense)', fontSize: '1.125rem' }}>
                      {formatKRW(card.thisMonthBill)}
                    </div>
                    <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      {card.billingMonth} 청구 기준
                    </div>
                  </div>

                  <div style={{ backgroundColor: 'rgba(0, 0, 0, 0.15)', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                    <div className="stat-label" style={{ fontSize: '0.6875rem' }}>현재 기준 사용 금액</div>
                    <div className="stat-value" style={{ color: 'var(--text-primary)', fontSize: '1.125rem' }}>
                      {formatKRW(card.currentUsage)}
                    </div>
                    <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      실시간 사용 누적액
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span>📅 정산일 조건:</span>
                  <span>매월 마감일: <strong style={{ color: 'var(--text-primary)' }}>{card.closing_day}일</strong> / 출금일: <strong style={{ color: 'var(--text-primary)' }}>{card.payment_day}일</strong></span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span>💳 이번 달 청구 주기:</span>
                  <span>{card.billingPeriodStart} ~ {card.billingPeriodEnd}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>⏳ 현재 이용 집계 기간:</span>
                  <span>{card.currentPeriodStart} ~ {card.currentPeriodEnd}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Card Reg/Edit Modal */}
      {isModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">{editingCard ? '카드 정보 수정' : '신용카드 등록'}</h3>
              <button className="modal-close" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">카드명</label>
                  <input 
                    type="text" 
                    className="input-field" 
                    placeholder="예: 현대카드 ZERO, 삼성카드 taptap" 
                    value={cardName}
                    onChange={(e) => setCardName(e.target.value)}
                  />
                </div>
                
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">카드 이용 마감일(일)</label>
                    <input 
                      type="number" 
                      className="input-field" 
                      min="1" 
                      max="31" 
                      placeholder="예: 15"
                      value={closingDay}
                      onChange={(e) => setClosingDay(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">카드 결제 출금일(일)</label>
                    <input 
                      type="number" 
                      className="input-field" 
                      min="1" 
                      max="31" 
                      placeholder="예: 25"
                      value={paymentDay}
                      onChange={(e) => setPaymentDay(e.target.value)}
                    />
                  </div>
                </div>

                <div className="warning-alert" style={{ margin: 0 }}>
                  <span className="warning-icon">⚠️</span>
                  <span>
                    마감일은 반드시 출금일보다 앞서야 합니다. 등록된 신용카드는 데이터 일관성 및 정산 이력 유지를 위하여 <strong>시스템 내에서 삭제할 수 없습니다.</strong>
                  </span>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>취소</button>
                <button type="submit" className="btn btn-primary">{editingCard ? '수정 완료' : '카드 추가'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
