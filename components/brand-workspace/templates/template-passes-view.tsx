'use client';

import { useState } from 'react';
import type {
  SignedTemplateContractView,
  TemplatePassView,
} from '@/lib/brands/templates/service';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import { formatBrandTimestamp } from '../format';
import { TemplateSeatRing } from '../motion/workflow-explainers';
import styles from './template-passes.module.css';

export function TemplatePassesView({
  organizationId,
  locale,
  passes,
  contracts,
  inviteOrigin,
  copy,
}: {
  organizationId: string;
  locale: string;
  passes: TemplatePassView[];
  contracts: SignedTemplateContractView[];
  inviteOrigin: string;
  copy: CampaignOpsV2Copy['templates'];
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function copyInvite(passId: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(passId);
      setTimeout(() => setCopiedId((prev) => (prev === passId ? null : prev)), 2000);
    } catch {
      // Clipboard fallback ignored if blocked in non-HTTPS contexts.
    }
  }

  if (passes.length === 0) {
    return (
      <div className={styles.empty} data-template-passes-empty>
        <h2>{copy.emptyTitle}</h2>
        <p>{copy.emptyBody}</p>
        <a
          className={styles.primaryCta}
          href={`/brand/projects/new?organizationId=${encodeURIComponent(organizationId)}&track=template_build&start=ops`}
        >
          {copy.commissionCta}
        </a>
      </div>
    );
  }

  return (
    <div className={styles.wrap} data-template-passes-hub>
      <div className={styles.list}>
        {passes.map((pass) => {
          const baseOrigin = (inviteOrigin || 'https://twings.app').replace(/\/$/, '');
          const inviteUrl = `${baseOrigin}/t/${pass.code}`;
          const passContracts = contracts.filter((c) => c.passId === pass.id);
          const usd = (pass.perSeatFeeUsdCents / 100).toFixed(0);
          const krw = pass.perSeatFeeKrw.toLocaleString(locale === 'en' ? 'en-US' : 'ko-KR');
          const ringLabel = copy.seatsProgressAria
            .replace('{used}', String(pass.usedCount))
            .replace('{max}', String(pass.maxSeats));

          return (
            <section
              key={pass.id}
              className={styles.card}
              data-template-pass-card={pass.id}
            >
              <div className={styles.cardHead}>
                <div className={styles.headMain}>
                  <h2>{pass.title}</h2>
                  <div className={styles.metaRow}>
                    <span>
                      {copy.seatsUsed
                        .replace('{used}', String(pass.usedCount))
                        .replace('{max}', String(pass.maxSeats))}
                    </span>
                    <span>
                      {copy.perSeatFee.replace('{usd}', usd).replace('{krw}', krw)}
                    </span>
                    {pass.buildFeeKrw !== null && (
                      <span>
                        {copy.buildFeeLabel}:{' '}
                        {pass.buildFeeKrw.toLocaleString(locale === 'en' ? 'en-US' : 'ko-KR')}
                        {locale === 'en' ? ' KRW' : '원'}
                      </span>
                    )}
                  </div>
                </div>
                <div className={styles.headRight}>
                  <TemplateSeatRing used={pass.usedCount} max={pass.maxSeats} ariaLabel={ringLabel} />
                  <span className={styles.statusBadge}>{copy.statuses[pass.status]}</span>
                </div>
              </div>

              {pass.usageScope && <p className={styles.scopeText}>{pass.usageScope}</p>}

              <div className={styles.inviteBox}>
                <div>
                  <span className="bw-muted" style={{ display: 'block', fontSize: '12px' }}>
                    {copy.inviteLinkLabel}
                  </span>
                  <span className={styles.inviteUrl}>{inviteUrl}</span>
                </div>
                <button
                  type="button"
                  className="bw-button"
                  onClick={() => copyInvite(pass.id, inviteUrl)}
                >
                  {copiedId === pass.id ? copy.copied : copy.copyLink}
                </button>
              </div>

              <div>
                <h3 style={{ fontSize: '14px', margin: '0 0 8px' }}>
                  {copy.signedContractsTitle.replace('{count}', String(passContracts.length))}
                </h3>
                {passContracts.length === 0 ? (
                  <p className="bw-muted" style={{ margin: 0, fontSize: '13px' }}>
                    {copy.signedContractsEmpty}
                  </p>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>{copy.signerCol}</th>
                          <th>{copy.handleCol}</th>
                          <th>{copy.signedAtCol}</th>
                          <th>{copy.usageCol}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {passContracts.map((contract) => {
                          const cleanHandle = contract.snsHandle
                            ? `@${contract.snsHandle.replace(/^@+/, '')}`
                            : '—';
                          const statusKey = (contract.seatBillingStatus ?? 'recorded') as keyof typeof copy.billingStatuses;
                          const localizedBilling =
                            copy.billingStatuses[statusKey] ?? copy.billingStatuses.recorded;
  return (
    <tr key={contract.id} data-template-contract={contract.id}>
      <td>{contract.signerName}</td>
      <td>{cleanHandle}</td>
      <td>{formatBrandTimestamp(contract.signedAt, locale)}</td>
      <td>
        {contract.seatUsageId
          ? (() => {
              const cents = contract.seatFeeUsdCents ?? pass.perSeatFeeUsdCents;
              if (locale === 'en') {
                return `${localizedBilling} ($${(cents / 100).toFixed(0)})`;
              }
              const seatKrw =
                pass.perSeatFeeUsdCents > 0
                  ? Math.round((cents / pass.perSeatFeeUsdCents) * pass.perSeatFeeKrw)
                  : pass.perSeatFeeKrw;
              return `${localizedBilling} (${seatKrw.toLocaleString('ko-KR')}원)`;
            })()
          : copy.awaitingGeneration}
      </td>
    </tr>
  );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
