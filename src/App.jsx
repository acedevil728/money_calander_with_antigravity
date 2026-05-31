import React, { useState, useEffect } from 'react';
import { 
  Settings, 
  CreditCard, 
  FileText, 
  LayoutDashboard, 
  PieChart, 
  Calendar as CalendarIcon, 
  Clock, 
  PiggyBank, 
  Terminal 
} from 'lucide-react';

// Import Tabs
import SettingTab from './tabs/SettingTab.jsx';
import CardTab from './tabs/CardTab.jsx';
import EntriesTab from './tabs/EntriesTab.jsx';
import MainTab from './tabs/MainTab.jsx';
import SummaryTab from './tabs/SummaryTab.jsx';
import CalendarTab from './tabs/CalendarTab.jsx';
import FixedExpenseTab from './tabs/FixedExpenseTab.jsx';
import SavingsTab from './tabs/SavingsTab.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('main');
  const [toasts, setToasts] = useState([]);

  // Toast helper
  const showToast = (message, type = 'info') => {
    const id = Date.now() + Math.random().toString(36).substr(2, 9);
    setToasts(prev => [...prev, { id, message, type }]);
    
    // Auto-remove after 4 seconds
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  const removeToast = (id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Nav items configuration
  const navItems = [
    { id: 'main', name: 'Dashboard', icon: LayoutDashboard },
    { id: 'entries', name: '내역 입력', icon: FileText },
    { id: 'calendar', name: '달력 보기', icon: CalendarIcon },
    { id: 'summary', name: '월별 요약', icon: PieChart },
    { id: 'card', name: '카드 관리', icon: CreditCard },
    { id: 'fixed-expense', name: '고정지출', icon: Clock },
    { id: 'savings', name: '저축/자산', icon: PiggyBank },
    { id: 'setting', name: '설정', icon: Settings },
  ];

  return (
    <div className="app-wrapper">
      {/* Sidebar Navigation */}
      <aside className="sidebar">
        <div className="logo-container">
          <span className="logo-icon">📅</span>
          <span className="logo-text">MONEY CALENDAR</span>
        </div>
        
        <nav className="nav-links">
          {navItems.map(item => {
            const Icon = item.icon;
            return (
              <li 
                key={item.id}
                className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={18} />
                <span>{item.name}</span>
              </li>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            System Timezone: KST
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
            Version: 1.0.0
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        {activeTab === 'main' && <MainTab showToast={showToast} />}
        {activeTab === 'entries' && <EntriesTab showToast={showToast} />}
        {activeTab === 'calendar' && <CalendarTab showToast={showToast} />}
        {activeTab === 'summary' && <SummaryTab showToast={showToast} />}
        {activeTab === 'card' && <CardTab showToast={showToast} />}
        {activeTab === 'fixed-expense' && <FixedExpenseTab showToast={showToast} />}
        {activeTab === 'savings' && <SavingsTab showToast={showToast} />}
        {activeTab === 'setting' && <SettingTab showToast={showToast} />}
      </main>

      {/* Toast Notifications */}
      <div className="toast-container">
        {toasts.map(toast => (
          <div 
            key={toast.id} 
            className={`toast ${toast.type}`}
            onClick={() => removeToast(toast.id)}
          >
            <span>
              {toast.type === 'success' && '✅'}
              {toast.type === 'error' && '❌'}
              {toast.type === 'warning' && '⚠️'}
              {toast.type === 'info' && 'ℹ️'}
            </span>
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
