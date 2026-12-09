'use client';

import { useEffect, useState } from 'react';
import {
  OPERATE_STATUS_MATRIX,
  OPERATE_TOKENS,
  wcagAssess,
} from '@/lib/design/tokens';
import { CopyIdButton } from '@/components/admin/copy-text-button';
import {
  AdminPageHeader,
  AdminTable,
  FilterPills,
  MetricStrip,
  QueueCard,
  SectionJumpBar,
  StatusPill,
} from '@/components/admin/patterns';

/**
 * Live Admin Operate (v2.2) QA Showcase rendered directly in the Admin console CSS context
 * (outside `[data-ds-preview-root]`) so operators verify real production rules: zero `#FF58AE`
 * leakage, Selection vs Action vs Status polarity, 38px compact rows, and unified 20px H1 scale.
 */
export function OperateSection({
  locale,
  onCopyToken,
}: {
  locale: 'ko' | 'en';
  onCopyToken: (text: string) => void;
}) {
  const ko = locale === 'ko';
  const [diag, setDiag] = useState<{
    accent: string;
    h1Size: string;
    pinkLeaks: number;
  } | null>(null);

  useEffect(() => {
    const consoleRoot = document.querySelector<HTMLElement>('.admin-console');
    const h1 = document.querySelector<HTMLElement>('h1');
    const accent = consoleRoot
      ? getComputedStyle(consoleRoot).getPropertyValue('--accent').trim()
      : 'n/a';
    const h1Size = h1 ? getComputedStyle(h1).fontSize : 'n/a';
    let pinkLeaks = 0;
    for (const el of document.querySelectorAll<HTMLElement>('*')) {
      if (el.closest('[data-ds-preview-root]')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (
        [cs.color, cs.backgroundColor, cs.borderTopColor, cs.outlineColor].some(
          (v) => v && v.includes('255, 88, 174'),
        )
      ) {
        pinkLeaks += 1;
      }
    }
    setDiag({ accent, h1Size, pinkLeaks });
  }, []);

  return (
    <div data-ds-operate-board className="space-y-5">
      {/* Live Runtime Token Diagnostics (rendered in real Admin context) */}
      <MetricStrip
        label={ko ? '실시간 Operate 토큰 진단' : 'Live Operate Diagnostics'}
        items={[
          {
            key: 'op-accent',
            label: ko ? 'Admin --accent 계산값' : 'Computed --accent',
            value: diag ? diag.accent : OPERATE_TOKENS.ink.primary.$value,
            sub: ko ? '목표: #09090b (핑크 차단)' : 'Expected: #09090b',
          },
          {
            key: 'op-h1',
            label: ko ? '실측 H1 크기' : 'Computed H1 Size',
            value: diag ? diag.h1Size : '20px',
            sub: ko ? '데스크톱·모바일 동일 20px' : 'Unified 20px across breakpoints',
          },
          {
            key: 'op-pink-leak',
            label: ko ? '어드민 핑크 누출 수' : 'Pink Leaks Outside Stage',
            value: diag ? String(diag.pinkLeaks) : '0',
            tone: diag && diag.pinkLeaks > 0 ? 'fail' : 'done',
            sub: ko ? 'rgb(255, 88, 174) = 0건 필수' : 'Must remain 0',
          },
          {
            key: 'op-density',
            label: ko ? '테이블 밀도 규칙' : 'Operate Row Density',
            value: `${OPERATE_TOKENS.density.rowH} · ${OPERATE_TOKENS.density.ctrlSm}`,
            sub: ko ? '행 38px · 보조 버튼 28px' : '38px row · 28px small button',
          },
        ]}
      />

      {/* Action vs Selection vs Status Polarity */}
      <section className="admin-panel mt-7 border border-hairline">
        <header className="admin-panel-head flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-3">
          <h2 className="admin-panel-title text-[14px] font-semibold">
            {ko
              ? '역할 분리: 주 버튼(1개) · 선택 상태(중립) · 시맨틱 상태 알약(6종)'
              : 'Polarity: Primary CTA (1) · Selection (Neutral) · Status Pills (6)'}
          </h2>
          <div className="admin-action-row">
            <button type="button" className="admin-btn admin-btn-primary">
              {ko ? '주 실행 버튼' : 'Primary CTA'}
            </button>
            <button type="button" className="admin-btn">
              {ko ? '보조 버튼' : 'Secondary'}
            </button>
            <button type="button" className="admin-btn" data-size="sm">
              {ko ? '소형 28px' : 'Small 28px'}
            </button>
            <button type="button" className="admin-btn" data-size="sm" data-variant="ghost">
              {ko ? '고스트 행 액션' : 'Ghost Action'}
            </button>
          </div>
        </header>
        <div className="admin-panel-body space-y-4 p-5">
          <div>
            <p className="admin-field-label mb-2">
              {ko ? 'FilterPills — 선택됨은 검정 채움이 아닌 #ECECEF 중립 표면' : 'FilterPills — selected uses #ECECEF fill (never solid black)'}
            </p>
            <FilterPills
              label={ko ? '필터 예시' : 'Sample filters'}
              pills={[
                { key: 'all', label: ko ? '전체' : 'All', href: '#operate-all', count: '24', current: true },
                { key: 'queued', label: ko ? '대기' : 'Queued', href: '#operate-queued', count: '4', current: false },
                { key: 'failed', label: ko ? '실패' : 'Failed', href: '#operate-failed', count: '0', current: false },
              ]}
            />
          </div>

          <div>
            <p className="admin-field-label mb-2">
              {ko ? 'StatusPill 6종 — 도트 + 고대비 WCAG AA 틴트 (경고 warn과 중립 메타 hold 분리)' : '6 StatusPill Tones — dot + WCAG AA tinted pill (warn vs neutral hold)'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone="action">{ko ? '즉시 처리 · action' : 'action'}</StatusPill>
              <StatusPill tone="progress">{ko ? '진행 중 · progress' : 'progress'}</StatusPill>
              <StatusPill tone="done">{ko ? '완료 · done' : 'done'}</StatusPill>
              <StatusPill tone="warn">{ko ? '경고 · warn' : 'warn'}</StatusPill>
              <StatusPill tone="hold">{ko ? '대기·중립 · hold' : 'hold'}</StatusPill>
              <StatusPill tone="fail">{ko ? '실패 · fail' : 'fail'}</StatusPill>
              <span className="admin-text-danger text-[12.5px] font-medium">
                {ko ? '유효성 오류 문구 (.admin-text-danger)' : 'Validation error text (.admin-text-danger)'}
              </span>
            </div>
          </div>

          <div className="grid gap-2 md:grid-cols-3">
            {OPERATE_STATUS_MATRIX.map((item) => {
              const assess = wcagAssess(item.fg, item.bg, '#FFFFFF');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onCopyToken(`${item.fgLabel} on ${item.bgLabel} (${assess.ratio.toFixed(2)}:1)`)}
                  className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-paper)] px-3 py-2 text-left transition hover:border-[var(--admin-line-strong)]"
                >
                  <span className="text-[12px] font-medium text-[var(--admin-ink)]">
                    {ko ? item.labelKo : item.label}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                    style={{ background: item.bg, color: item.fg }}
                  >
                    {assess.ratio.toFixed(1)}:1 {assess.grade}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Real AdminPageHeader, SectionJumpBar, AdminTable, QueueCard, Empty */}
      <AdminPageHeader
        title={ko ? 'Operate 표준 페이지 리듬 미리보기' : 'Operate Pattern Specimens'}
        count="2"
        lede={ko ? '실제 admin/patterns.tsx 서버 컴포넌트와 CopyIdButton으로 구성된 표준 목록·상세 화면입니다.' : 'Canonical AdminPageHeader, CopyIdButton, AdminTable, and QueueCard specimens.'}
        actions={
          <div className="admin-action-row">
            <CopyIdButton value="9b000000-0000-4000-8000-000000000004" copyLabel={ko ? '예시 UUID 복사' : 'Copy UUID'} copiedLabel={ko ? '복사됨' : 'Copied'} />
          </div>
        }
      />

      <SectionJumpBar
        label={ko ? '섹션 이동 예시' : 'Sample jump bar'}
        items={[
          { id: 'op-spec-table', label: ko ? '운영 테이블' : 'Table', count: '2' },
          { id: 'op-spec-queues', label: ko ? '대기열' : 'Queues', count: '1', tone: 'action' },
        ]}
      />

      <div id="op-spec-table">
        <AdminTable
          caption={ko ? 'Operate 테이블 견본' : 'Operate table specimen'}
          columns={[
            { key: 'id', label: 'ID' },
            { key: 'title', label: ko ? '항목' : 'Item' },
            { key: 'status', label: ko ? '상태' : 'Status' },
            { key: 'amount', label: ko ? '금액' : 'Amount', numeric: true },
            { key: 'actions', label: ko ? '동작' : 'Actions', numeric: true },
          ]}
          rows={[
            {
              key: 'row-1',
              cells: {
                id: (
                  <CopyIdButton
                    value="891cbe18-c4e6-4412-a0a1-59f95d3c723b"
                    href="#operate-row-1"
                    copyLabel={ko ? 'ID 복사' : 'Copy ID'}
                    copiedLabel={ko ? '복사됨' : 'Copied'}
                  />
                ),
                title: <a href="#operate-row-1" className="admin-row-link font-medium">fur-night-out-image-set</a>,
                status: <StatusPill tone="done">{ko ? '통과' : 'Passed'}</StatusPill>,
                amount: '₩2,500',
                actions: (
                  <a href="#operate-row-1" className="admin-btn" data-size="sm" data-variant="ghost">
                    {ko ? '열기' : 'Open'}
                  </a>
                ),
              },
            },
            {
              key: 'row-2',
              cells: {
                id: (
                  <CopyIdButton
                    value="5b0d1831-e691-4baf-b326-7f0932bbd8ee"
                    href="#operate-row-2"
                    copyLabel={ko ? 'ID 복사' : 'Copy ID'}
                    copiedLabel={ko ? '복사됨' : 'Copied'}
                  />
                ),
                title: <a href="#operate-row-2" className="admin-row-link font-medium">bridal-editorial-5-shots</a>,
                status: <StatusPill tone="fail">{ko ? '검수 실패' : 'Failed'}</StatusPill>,
                amount: '₩1,900',
                actions: (
                  <a href="#operate-row-2" className="admin-btn" data-size="sm" data-variant="ghost">
                    {ko ? '확인' : 'Inspect'}
                  </a>
                ),
              },
            },
          ]}
          empty={<p className="admin-empty">{ko ? '항목 없음' : 'Empty'}</p>}
        />
      </div>

      <div id="op-spec-queues" className="grid gap-4 md:grid-cols-2">
        <QueueCard
          title={ko ? '대기열 (0건 접기 적용 예시)' : 'Queue Card Specimen (Collapse Zero)'}
          locale={locale}
          collapseZero
          rows={[
            { key: 'qc-pending', label: ko ? '검수 대기 템플릿' : 'Templates pending review', href: '/admin/prompts?status=pending', count: 1 },
            { key: 'qc-clear', label: ko ? '수동 결제 확인' : 'Manual payment check', href: '/admin/payments?status=manual', count: 0 },
          ]}
          labels={{
            clear: ko ? '없음' : 'None',
            unknown: ko ? '확인 불가' : 'Unavailable',
            unknownHint: '',
            showZero: ko ? '처리 대기 없음 ({count}건)' : 'Show {count} clear',
          }}
        />
        <div className="admin-empty flex flex-col items-start justify-center gap-1.5 text-left">
          <p className="font-semibold text-[var(--admin-ink)]">
            {ko ? '표준 빈 상태 (Empty State)' : 'Canonical Empty State'}
          </p>
          <p className="text-[12.5px] text-[var(--admin-muted)]">
            {ko
              ? '점선 테두리를 제거하고 실선 hairline + 명확한 다음 행동으로 대체합니다.'
              : 'Replaces dashed fallback boxes with clean hairline cards and a direct next action.'}
          </p>
        </div>
      </div>
    </div>
  );
}
