import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { formatJoinDate, formatLeaveNum } from './Leaves';
import './Leaves.css';

// Leave policy page. Rates and dates come from the accrual rule assigned to the signed-in user.
export default function LeavePolicy({ user, isActive = true }) {
  const [balance, setBalance] = useState(null);
  const userId = user?.id;

  const fetchBalance = useCallback(async () => {
    if (!userId) return;
    try {
      setBalance(await api.get(`/leaves/balances?userId=${encodeURIComponent(userId)}`));
    } catch (err) {
      console.error('Failed to load leave policy details:', err);
    }
  }, [userId]);

  useEffect(() => {
    fetchBalance();
  }, [fetchBalance]);

  useAutoRefresh(fetchBalance, isActive, ['/leaves']);

  const casualPerMonth = balance?.casualLeave?.ratePerMonth ?? 0;
  const sickPerMonth = balance?.medicalLeave?.ratePerMonth ?? 0;

  return (
    <div className="lv-container">
      <div className="lv-section-card">
        <div className="lv-policy-grid">
          <div className="lv-policy-card">
            <h4>Casual Leave (CL) · {casualPerMonth} Day/Month ({formatLeaveNum(casualPerMonth * 12)}/Year)</h4>
            <ul>
              <li>Accrues at <strong>{casualPerMonth} day per month</strong> within your accrual dates.</li>
              <li>Can be taken as Full Day or Half Day (First Half or Second Half).</li>
              <li>Employees can only apply up to their earned + brought-forward (BF) balance.</li>
              <li>Unused Casual Leave carries forward into the next year as Bring Forward (BF).</li>
            </ul>
          </div>

          <div className="lv-policy-card">
            <h4>Sick Leave (SL) · {sickPerMonth} Day/Month ({formatLeaveNum(sickPerMonth * 12)}/Year)</h4>
            <ul>
              <li>Accrues at <strong>{sickPerMonth} day per month</strong> within your accrual dates.</li>
              <li>Intended for illness, medical consultations, or recovery (Full Day or Half Day).</li>
              <li>Employees can only apply up to their earned + brought-forward (BF) balance.</li>
              <li>Unused Sick Leave carries forward into the next year as Bring Forward (BF).</li>
            </ul>
          </div>

          <div className="lv-policy-card">
            <h4>Monthly Accrual & Bring Forward (BF)</h4>
            <ul>
              <li>Leaves are credited month by month (e.g., in January with 0 BF, only {casualPerMonth} CL and {sickPerMonth} SL are available).</li>
              <li><strong>Total = BF + Earn</strong>, and <strong>Balance = Total − Taken</strong>.</li>
              <li>Your accrual rule: <strong>{balance?.accrual?.ruleName || 'Not assigned'}</strong>{balance?.accrual?.startDate ? ` (from ${formatJoinDate(balance.accrual.startDate)}${balance.accrual.endDate ? ` to ${formatJoinDate(balance.accrual.endDate)}` : ''})` : ''}. Admin sets the rule and dates for each employee in <strong>Leave Assignment</strong>.</li>
              <li><strong>Earn</strong> includes monthly accruals and any leave an Admin assigns manually.</li>
            </ul>
          </div>

          <div className="lv-policy-card">
            <h4>Weekend & Holiday Calculation Rule</h4>
            <ul>
              <li><strong>Saturdays & Sundays are weekly offs</strong> unless marked as a Working Day in Company Calendar.</li>
              <li>Weekends and declared company holidays inside a leave range are excluded from leave deductions.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
