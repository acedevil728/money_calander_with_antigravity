import React, { useState, useEffect } from 'react';
import { Download, Upload, Trash2, ShieldAlert } from 'lucide-react';

export default function SettingTab({ showToast }) {
  const [subTab, setSubTab] = useState('large'); // large, small
  const [categories, setCategories] = useState([]);
  const [settings, setSettings] = useState({ log_level: 'INFO' });
  const [logs, setLogs] = useState([]);
  
  // Category Form Inputs
  const [catType, setCatType] = useState('expense');
  const [largeInput, setLargeInput] = useState('');
  const [selectedLarge, setSelectedLarge] = useState('');
  const [smallInput, setSmallInput] = useState('');

  // Fetch Categories, Settings, and Logs
  const fetchData = async () => {
    try {
      const catRes = await fetch('/api/categories');
      const cats = await catRes.json();
      setCategories(cats);

      const settingsRes = await fetch('/api/settings');
      const setts = await settingsRes.json();
      setSettings(setts);

      const logsRes = await fetch('/api/logs');
      const logData = await logsRes.json();
      setLogs(logData);
    } catch (err) {
      showToast('데이터를 불러오는데 실패했습니다: ' + err.message, 'error');
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Filter lists for cascading dropdowns
  const uniqueLarge = [
    ...new Set(categories.filter(c => c.type === catType).map(c => c.large))
  ].filter(l => l !== '미분류');

  // Handle Category Additions
  const handleAddLarge = async (e) => {
    e.preventDefault();
    if (!largeInput.trim()) return;
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: catType,
          large: largeInput.trim(),
          small: '미분류'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      showToast('대분류가 등록되었습니다.', 'success');
      setLargeInput('');
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAddSmall = async (e) => {
    e.preventDefault();
    if (!selectedLarge || !smallInput.trim()) return;
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: catType,
          large: selectedLarge,
          small: smallInput.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      showToast('소분류가 등록되었습니다.', 'success');
      setSmallInput('');
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Delete Category (removes matching row)
  const handleDeleteCategory = async (id) => {
    if (!window.confirm('정말 이 카테고리를 삭제하시겠습니까? 관련 내역에 적용되어 있다면 삭제가 차단됩니다.')) return;
    try {
      const res = await fetch(`/api/categories/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      showToast('카테고리가 삭제되었습니다.', 'success');
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Setting update
  const handleLogLevelChange = async (level) => {
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'log_level', value: level })
      });
      if (!res.ok) throw new Error('설정 저장 실패');
      setSettings(prev => ({ ...prev, log_level: level }));
      showToast(`로그 레벨이 ${level}로 변경되었습니다.`, 'success');
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleClearLogs = async () => {
    if (!window.confirm('모든 시스템 로그를 삭제하시겠습니까?')) return;
    try {
      await fetch('/api/logs/clear', { method: 'POST' });
      showToast('로그가 비워졌습니다.', 'success');
      fetchData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleResetDatabase = async () => {
    const firstConfirm = window.confirm(
      '⚠️ 경고: 이 작업을 수행하면 가계부 내역, 등록된 카드 정보, 고정 지출 설정, 예적금 데이터가 모두 영구 삭제되고 기본 카테고리만 남게 됩니다.\n\n정말 데이터베이스를 초기화하시겠습니까?'
    );
    if (!firstConfirm) return;

    const secondConfirm = window.confirm(
      '🚨 마지막 확인: 정말 모든 데이터를 초기화하시겠습니까? 삭제된 데이터는 절대 복구할 수 없습니다.'
    );
    if (!secondConfirm) return;

    try {
      const res = await fetch('/api/reset', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '초기화 실패');

      showToast('데이터베이스가 성공적으로 초기화되었습니다.', 'success');
      fetchData();
    } catch (err) {
      showToast('초기화 실패: ' + err.message, 'error');
    }
  };

  // Backup Trigger
  const handleBackup = () => {
    window.location.href = '/api/backup';
    showToast('통합 백업 JSON 파일 다운로드가 시작되었습니다.', 'success');
  };

  const handleBackupEntriesOnly = () => {
    window.location.href = '/api/backup/entries';
    showToast('수입/소비 내역 백업 CSV 파일 다운로드가 시작되었습니다.', 'success');
  };

  // Restore Trigger
  const handleRestore = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const jsonData = JSON.parse(event.target.result);
        let confirmMsg = '주의: 백업 복구 시 현재 가계부의 모든 데이터가 삭제되고 백업 파일 내용으로 덮어써집니다. 계속하시겠습니까?';
        
        if (jsonData.type === 'manual_entries_only') {
          confirmMsg = '주의: [수입/소비 내역만 복구] 백업 파일을 감지했습니다. 복구 시 현재 저장되어 있는 수입/소비 내역(고정지출 제외)이 모두 삭제되고 백업된 내역으로 덮어써집니다. 계속하시겠습니까? (기타 설정, 카드, 고정지출 마스터 규칙, 예적금 데이터는 보존됩니다.)';
        }

        if (!window.confirm(confirmMsg)) {
          e.target.value = '';
          return;
        }

        const res = await fetch('/api/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(jsonData)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        showToast('가계부 데이터 복구가 성공적으로 완료되었습니다.', 'success');
        fetchData();
      } catch (err) {
        showToast('복구 중 오류가 발생했습니다: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = ''; // Reset input
  };

  const handleRestoreCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!window.confirm('주의: CSV 복구 시 현재 가계부의 모든 소비/지출 내역(entries)이 삭제되고 CSV 파일 내용으로 덮어써집니다. 계속하시겠습니까?')) {
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const csvData = event.target.result;
        const res = await fetch('/api/restore/csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ csv: csvData })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        showToast('CSV 가계부 내역 복구가 완료되었습니다.', 'success');
        fetchData();
      } catch (err) {
        showToast('CSV 복구 중 오류: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRestoreCategoriesCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!window.confirm('주의: 카테고리 CSV 복구 시 기존 카테고리가 전부 삭제되고 새로 등록됩니다. 계속하시겠습니까?')) {
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const res = await fetch('/api/restore/categories-csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ csv: event.target.result })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        showToast('카테고리 CSV 복구가 완료되었습니다.', 'success');
        fetchData();
      } catch (err) {
        showToast('카테고리 복구 중 오류: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRestoreCardsCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!window.confirm('주의: 카드 정보 CSV 복구 시 기존 등록 카드가 전부 삭제되고 새로 등록됩니다. 계속하시겠습니까?')) {
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const res = await fetch('/api/restore/cards-csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ csv: event.target.result })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        showToast('카드 정보 CSV 복구가 완료되었습니다.', 'success');
        fetchData();
      } catch (err) {
        showToast('카드 복구 중 오류: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRestoreFixedExpensesCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!window.confirm('주의: 고정 지출 CSV 복구 시 기존 설정이 삭제되고 새로 등록됩니다. 계속하시겠습니까?')) {
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const res = await fetch('/api/restore/fixed-expenses-csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ csv: event.target.result })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        showToast('고정 지출 CSV 복구가 완료되었습니다.', 'success');
        fetchData();
      } catch (err) {
        showToast('고정 지출 복구 중 오류: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRestoreSavingsCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!window.confirm('주의: 예적금 CSV 복구 시 기존 데이터가 삭제되고 새로 등록됩니다. 계속하시겠습니까?')) {
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const res = await fetch('/api/restore/savings-csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ csv: event.target.result })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        showToast('예적금 CSV 복구가 완료되었습니다.', 'success');
        fetchData();
      } catch (err) {
        showToast('예적금 복구 중 오류: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const downloadCSV = (filename, headers, rows) => {
    const BOM = '\uFEFF';
    const csvContent = BOM + headers + '\n' + rows.join('\n') + '\n';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // CSV Template Downloaders
  const handleDownloadTemplate = () => {
    const headers = '날짜,구분,대분류,소분류,내역,금액,카드사용여부,카드명,할부개월수';
    const examples = [
      '2026-05-20,입금,급여,정기급여,5월 정기 급여,3500000,0,,1',
      '2026-05-21,출금,식비,카페,스타벅스 라떼,4500,0,,1',
      '2026-05-22,출금,식비,음식점,가족 주말 외식,120000,1,국민카드,1',
      '2026-05-22,출금,생활,쿠팡,봄 이불 교체 벌크 구매,89000,1,현대카드,3',
      '2026-05-23,입금,기타,당근마켓,안쓰는 자전거 판매,50000,0,,1'
    ];
    downloadCSV('ledger_import_template.csv', headers, examples);
    showToast('수동 업로드용 가계부 내역 CSV 예시 템플릿이 다운로드되었습니다.', 'success');
  };

  const handleDownloadCategoriesTemplate = () => {
    const headers = '구분,대분류,소분류';
    const examples = [
      '지출,식비,미분류',
      '지출,식비,패밀리레스토랑',
      '지출,생활,욕실용품',
      '수입,급여,정기급여',
      '수입,기타,당근마켓'
    ];
    downloadCSV('categories_import_template.csv', headers, examples);
    showToast('카테고리 CSV 예시 템플릿이 다운로드되었습니다.', 'success');
  };

  const handleDownloadCardsTemplate = () => {
    const headers = '카드명,마감일,출금일';
    const examples = [
      '국민카드,15,25',
      '현대카드,20,27',
      '신한카드,14,24'
    ];
    downloadCSV('cards_import_template.csv', headers, examples);
    showToast('카드 정보 CSV 예시 템플릿이 다운로드되었습니다.', 'success');
  };

  const handleDownloadFixedExpensesTemplate = () => {
    const headers = '대분류,소분류,내역,금액,시작일,종료일,지출일';
    const examples = [
      '주거/통신,전기요금,아파트 전기세,54000,2026-01-01,,18',
      '생활,쿠팡,와우 멤버십 구독,4990,2026-03-05,2026-12-31,5'
    ];
    downloadCSV('fixed_expenses_import_template.csv', headers, examples);
    showToast('고정 지출 CSV 예시 템플릿이 다운로드되었습니다.', 'success');
  };

  const handleDownloadSavingsTemplate = () => {
    const headers = '구분,상품명,원금,금리,기간,시작일,총합계산제외,상태';
    const examples = [
      '정기예금,우리 청년우대적금,300000,5.5,24,2026-02-01,0,active',
      '자유적금,주택청약저축,100000,2.1,60,2026-01-15,1,active'
    ];
    downloadCSV('savings_import_template.csv', headers, examples);
    showToast('예적금 CSV 예시 템플릿이 다운로드되었습니다.', 'success');
  };

  // Grouped display helpers
  const getLargeList = () => {
    return categories
      .filter(c => c.type === catType && c.small === '미분류');
  };

  const getSmallList = () => {
    return categories
      .filter(c => c.type === catType && c.small !== '미분류');
  };

  return (
    <div>
      <div className="tab-header">
        <div>
          <h1 className="tab-title">설정 관리 (Settings)</h1>
          <p className="tab-subtitle">가계부 기본 설정, 백업 및 복구, 카테고리를 관리합니다.</p>
        </div>
      </div>

      <div className="grid-cols-2">
        {/* Left Side: Category Management */}
        <div className="glass-card">
          <h2 className="stat-label" style={{ marginBottom: '1rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
            카테고리 계층 구조 관리
          </h2>
          
          <div className="form-group">
            <label className="form-label">구분 선택</label>
            <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
              <label className="checkbox-group">
                <input 
                  type="radio" 
                  name="catType" 
                  checked={catType === 'expense'} 
                  onChange={() => { setCatType('expense'); setSelectedLarge(''); }}
                  style={{ accentColor: 'var(--accent-expense)' }}
                />
                <span>출금 (지출)</span>
              </label>
              <label className="checkbox-group">
                <input 
                  type="radio" 
                  name="catType" 
                  checked={catType === 'income'} 
                  onChange={() => { setCatType('income'); setSelectedLarge(''); }}
                  style={{ accentColor: 'var(--accent-income)' }}
                />
                <span>입금 (수익)</span>
              </label>
            </div>
          </div>

          <div className="sub-tab-nav">
            <button 
              className={`sub-tab-btn ${subTab === 'large' ? 'active' : ''}`}
              onClick={() => setSubTab('large')}
            >
              1. 대분류 정의
            </button>
            <button 
              className={`sub-tab-btn ${subTab === 'small' ? 'active' : ''}`}
              onClick={() => setSubTab('small')}
            >
              2. 소분류 입력
            </button>
          </div>

          {/* Sub-tab 1: Large Categories */}
          {subTab === 'large' && (
            <div>
              <form onSubmit={handleAddLarge} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem' }}>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="새 대분류명 입력"
                  value={largeInput}
                  onChange={(e) => setLargeInput(e.target.value)}
                />
                <button type="submit" className="btn btn-primary" style={{ whiteSpace: 'nowrap' }}>등록</button>
              </form>

              <div className="table-container" style={{ maxHeight: '300px' }}>
                <table className="base-table">
                  <thead>
                    <tr>
                      <th>대분류명</th>
                      <th style={{ width: '60px', textAlign: 'center' }}>삭제</th>
                    </tr>
                  </thead>
                  <tbody>
                    {getLargeList().length === 0 ? (
                      <tr><td colSpan="2" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>등록된 대분류가 없습니다.</td></tr>
                    ) : (
                      getLargeList().map(c => (
                        <tr key={c.id}>
                          <td>{c.large}</td>
                          <td style={{ textAlign: 'center' }}>
                            <Trash2 size={16} className="amount-expense" style={{ cursor: 'pointer' }} onClick={() => handleDeleteCategory(c.id)} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sub-tab 2: Small Categories */}
          {subTab === 'small' && (
            <div>
              <form onSubmit={handleAddSmall} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.25rem' }}>
                <div className="form-row">
                  <select 
                    className="input-field"
                    value={selectedLarge}
                    onChange={(e) => { setSelectedLarge(e.target.value); }}
                  >
                    <option value="">-- 대분류 선택 --</option>
                    {uniqueLarge.map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input 
                    type="text" 
                    className="input-field" 
                    placeholder="새 소분류명 입력"
                    value={smallInput}
                    onChange={(e) => setSmallInput(e.target.value)}
                    disabled={!selectedLarge}
                  />
                  <button type="submit" className="btn btn-primary" style={{ whiteSpace: 'nowrap' }} disabled={!selectedLarge}>등록</button>
                </div>
              </form>

              <div className="table-container" style={{ maxHeight: '300px' }}>
                <table className="base-table">
                  <thead>
                    <tr>
                      <th>대분류</th>
                      <th>소분류명</th>
                      <th style={{ width: '60px', textAlign: 'center' }}>삭제</th>
                    </tr>
                  </thead>
                  <tbody>
                    {getSmallList().length === 0 ? (
                      <tr><td colSpan="3" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>등록된 소분류가 없습니다.</td></tr>
                    ) : (
                      getSmallList().map(c => (
                        <tr key={c.id}>
                          <td style={{ color: 'var(--text-muted)' }}>{c.large}</td>
                          <td>{c.small}</td>
                          <td style={{ textAlign: 'center' }}>
                            <Trash2 size={16} className="amount-expense" style={{ cursor: 'pointer' }} onClick={() => handleDeleteCategory(c.id)} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right Side: Backups & Logs */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          
          {/* Data Backup Card */}
          <div className="glass-card">
            <h2 className="stat-label" style={{ marginBottom: '1rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
              데이터 백업 및 복구
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
              전체 가계부 상태를 JSON 백업 파일로 내보내거나 복구할 수 있으며, 각 테이블별로 CSV 파일을 통해 가져오기를 수행할 수 있습니다.
            </p>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1.25rem' }}>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button onClick={handleBackup} className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }}>
                  <Download size={16} />
                  JSON 전체 백업
                </button>

                <label className="btn btn-secondary" style={{ display: 'inline-flex', cursor: 'pointer', flex: 1, justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}>
                  <Upload size={16} />
                  JSON 백업 복구
                  <input 
                    type="file" 
                    accept=".json" 
                    style={{ display: 'none' }} 
                    onChange={handleRestore}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button onClick={handleBackupEntriesOnly} className="btn btn-secondary" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--accent-primary)', color: 'var(--text-primary)' }}>
                  <Download size={16} />
                  수입/소비 내역만 백업
                </button>
              </div>
            </div>

            <div>
              <h3 style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                테이블별 CSV 가져오기 & 템플릿
              </h3>
              
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {/* 1. Entries */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255, 255, 255, 0.02)', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>가계부 내역 (Entries)</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button onClick={handleDownloadTemplate} className="btn btn-secondary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto' }}>양식</button>
                    <label className="btn btn-primary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto', display: 'inline-flex', cursor: 'pointer', margin: 0 }}>
                      불러오기
                      <input type="file" accept=".csv" style={{ display: 'none' }} onChange={handleRestoreCSV} />
                    </label>
                  </div>
                </div>

                {/* 2. Categories */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255, 255, 255, 0.02)', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>카테고리 (Categories)</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button onClick={handleDownloadCategoriesTemplate} className="btn btn-secondary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto' }}>양식</button>
                    <label className="btn btn-primary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto', display: 'inline-flex', cursor: 'pointer', margin: 0 }}>
                      불러오기
                      <input type="file" accept=".csv" style={{ display: 'none' }} onChange={handleRestoreCategoriesCSV} />
                    </label>
                  </div>
                </div>

                {/* 3. Cards */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255, 255, 255, 0.02)', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>카드 정보 (Cards)</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button onClick={handleDownloadCardsTemplate} className="btn btn-secondary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto' }}>양식</button>
                    <label className="btn btn-primary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto', display: 'inline-flex', cursor: 'pointer', margin: 0 }}>
                      불러오기
                      <input type="file" accept=".csv" style={{ display: 'none' }} onChange={handleRestoreCardsCSV} />
                    </label>
                  </div>
                </div>

                {/* 4. Fixed Expenses */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255, 255, 255, 0.02)', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>고정 지출 (Fixed Expenses)</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button onClick={handleDownloadFixedExpensesTemplate} className="btn btn-secondary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto' }}>양식</button>
                    <label className="btn btn-primary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto', display: 'inline-flex', cursor: 'pointer', margin: 0 }}>
                      불러오기
                      <input type="file" accept=".csv" style={{ display: 'none' }} onChange={handleRestoreFixedExpensesCSV} />
                    </label>
                  </div>
                </div>

                {/* 5. Savings */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255, 255, 255, 0.02)', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>예적금 (Savings)</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button onClick={handleDownloadSavingsTemplate} className="btn btn-secondary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto' }}>양식</button>
                    <label className="btn btn-primary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', height: 'auto', display: 'inline-flex', cursor: 'pointer', margin: 0 }}>
                      불러오기
                      <input type="file" accept=".csv" style={{ display: 'none' }} onChange={handleRestoreSavingsCSV} />
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Logs and System Settings */}
          <div className="glass-card" style={{ flexGrow: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h2 className="stat-label" style={{ fontSize: '1rem', color: 'var(--text-primary)' }}>
                시스템 로깅 및 제어
              </h2>
              <button onClick={handleClearLogs} className="btn btn-danger" style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}>
                로그 비우기
              </button>
            </div>

            <div className="form-group">
              <label className="form-label">현재 Logging Level 선택</label>
              <select 
                className="input-field" 
                value={settings.log_level || 'INFO'}
                onChange={(e) => handleLogLevelChange(e.target.value)}
              >
                <option value="DEBUG">DEBUG (가장 상세한 추적)</option>
                <option value="INFO">INFO (기본 정보 기록)</option>
                <option value="WARN">WARN (주의 필요 알림)</option>
                <option value="ERROR">ERROR (치명적인 오류 발생)</option>
              </select>
            </div>

            <label className="form-label">최근 시스템 로그 실시간 조회</label>
            <div className="log-viewer">
              {logs.length === 0 ? (
                <div style={{ color: 'var(--text-muted)' }}>기록된 시스템 로그가 없습니다.</div>
              ) : (
                logs.map(log => (
                  <div key={log.id} className={`log-line ${log.level}`}>
                    [{log.timestamp}] [{log.level}] {log.message} {log.details ? ` | ${log.details}` : ''}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Danger Zone */}
          <div className="glass-card" style={{ border: '1px solid rgba(239, 68, 68, 0.2)' }}>
            <h2 className="stat-label" style={{ marginBottom: '0.75rem', fontSize: '1rem', color: 'var(--accent-expense)' }}>
              위험 구역 (Danger Zone)
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
              이 가계부 프로그램의 모든 데이터(소비내역, 카드, 고정지출, 예적금)를 일괄 삭제하고 최초 상태로 되돌립니다.
            </p>
            <button 
              onClick={handleResetDatabase} 
              className="btn btn-danger" 
              style={{ width: '100%', justifyContent: 'center', backgroundColor: 'rgba(239, 68, 68, 0.2)', color: '#ef4444', border: '1px solid #ef4444' }}
            >
              ⚠️ 데이터베이스 전체 초기화
            </button>
          </div>

        </div>
      </div>
    </div>
  );
}
