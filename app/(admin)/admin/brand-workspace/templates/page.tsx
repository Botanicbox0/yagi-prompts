import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { formatDate } from '@/lib/i18n/format';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import { loadPublishedPrompts } from '@/lib/prompts/repo';
import {
  AdminShell,
  BUTTON,
  BUTTON_PRIMARY,
  Field,
  INPUT,
  OpForm,
  OutcomeBanner,
  Panel,
} from '@/components/admin/chrome';
import { AdminPageHeader } from '@/components/admin/patterns';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string): string | undefined => {
  const v = params[key];
  return typeof v === 'string' ? v : undefined;
};

export default async function AdminTemplatePassesPage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams>;
}) {
  const [, sql, locale, query] = await Promise.all([
    requireAdmin(),
    getSqlRunner(),
    getLocaleFromHeaders(),
    searchParams ?? Promise.resolve({} as SearchParams),
  ]);
  const dict = getDictionary(locale);
  const v2 = dict.campaignOpsV2;
  const ready = sql ? await campaignOpsV2Ready(sql) : false;

  const [orgs, prompts, passes, usages] =
    sql
      ? await Promise.all([
          sql
            .query<{ id: string; name: string }>(
              `select id, name from brand_organizations order by name asc limit 200`,
            )
            .then((r) => r.rows),
          loadPublishedPrompts(sql).catch(() => []),
          ready
            ? sql
                .query<{
                  id: string;
                  organization_name: string;
                  code: string;
                  title: string;
                  style_slug: string;
                  max_seats: number;
                  per_seat_fee_usd_cents: number;
                  per_seat_fee_krw: number;
                  build_fee_krw: number | null;
                  status: string;
                  signed_count: number;
                  used_count: number;
                  created_at: string;
                }>(
                  `select p.*,
                          o.name as organization_name,
                          (select count(*)::int from brand_template_contracts c where c.pass_id = p.id) as signed_count,
                          (select count(*)::int from brand_template_seat_usages u where u.pass_id = p.id) as used_count
                     from brand_template_passes p
                     join brand_organizations o on o.id = p.organization_id
                    order by p.created_at desc
                    limit 100`,
                )
                .then((r) => r.rows)
            : Promise.resolve([]),
          ready
            ? sql
                .query<{
                  id: string;
                  pass_code: string;
                  signer_name: string;
                  sns_handle: string | null;
                  fee_usd_cents: number;
                  fee_krw: number;
                  billing_status: string;
                  created_at: string;
                }>(
                  `select u.id, p.code as pass_code, c.signer_name, c.sns_handle, u.fee_usd_cents, u.fee_krw, u.billing_status, u.created_at
                     from brand_template_seat_usages u
                     join brand_template_passes p on p.id = u.pass_id
                     join brand_template_contracts c on c.id = u.contract_id
                    order by u.created_at desc
                    limit 100`,
                )
                .then((r) => r.rows)
            : Promise.resolve([]),
        ])
      : [[], [], [], []];

  return (
    <AdminShell dict={dict.admin} locale={locale} active="brandWorkspace">
      <AdminPageHeader
        back={{ href: '/admin/brand-workspace', label: dict.adminConsole.nav.brandWorkspace }}
        title={v2.admin.templatePassTitle}
        lede="브랜드별 전용 템플릿 초대 링크(/t/[code]), 플랫폼 내 전자 계약 체결 및 인당 $30 생성 과금 원장을 관리합니다."
      />

      <OutcomeBanner
        dict={dict.admin}
        ok={one(query, 'ok')}
        err={one(query, 'err')}
        detail={one(query, 'detail')}
        showDetailForOk
      />

      <div className="space-y-6" data-admin-template-passes>
        <Panel title={v2.admin.createPassCta}>
          {!ready ? (
            <p className="font-mono text-code opacity-60">
              마이그레이션 0212/0213 적용 후 발급할 수 있습니다.
            </p>
          ) : (
            <OpForm
              op="templatePass.create"
              back="/admin/brand-workspace/templates"
              className="grid gap-3 md:grid-cols-2"
            >
              <Field label="브랜드 조직">
                <select name="organizationId" required className={INPUT}>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="패스 제목">
                <input type="text" name="title" required placeholder="2026 FW 인플루언서 전용 포맷" className={INPUT} />
              </Field>
              <Field label="템플릿 슬러그 (styleSlug)">
                <input type="text" name="styleSlug" required list="tp-style-slugs" className={INPUT} />
                <datalist id="tp-style-slugs">
                  {prompts.map((p) => (
                    <option key={p.slug} value={p.slug} />
                  ))}
                </datalist>
              </Field>
              <Field label="초대 코드 (선택, 8~48자)">
                <input type="text" name="code" placeholder="비워두면 자동 발급" className={INPUT} />
              </Field>
              <Field label="계약서 제목">
                <input
                  type="text"
                  name="contractTitle"
                  required
                  defaultValue="브랜드 전용 템플릿 활용 및 초상권 이용 계약서"
                  className={INPUT}
                />
              </Field>
              <Field label="활용 범위 요약">
                <input
                  type="text"
                  name="usageScope"
                  defaultValue="계약 체결일로부터 6개월간 브랜드 공식 SNS 및 유료 광고 집행 허용"
                  className={INPUT}
                />
              </Field>
              <Field label="최대 생성 인원 (maxSeats)">
                <input type="number" name="maxSeats" min={1} max={5000} defaultValue={30} className={INPUT} />
              </Field>
              <Field label="인당 수수료 USD 센트 ($30 = 3000)">
                <input type="number" name="perSeatFeeUsdCents" min={0} defaultValue={3000} className={INPUT} />
              </Field>
              <Field label="인당 환산 원화 (KRW)">
                <input type="number" name="perSeatFeeKrw" min={0} defaultValue={42000} className={INPUT} />
              </Field>
              <Field label="템플릿 제작비 원화 (선택)">
                <input type="number" name="buildFeeKrw" min={0} placeholder="예: 1500000" className={INPUT} />
              </Field>
              <div className="md:col-span-2">
                <Field label="계약서 본문 (20자 이상)">
                  <textarea
                    name="contractBody"
                    rows={5}
                    required
                    defaultValue="본 계약을 통해 크리에이터는 본인의 초상권이 포함된 생성 결과물을 브랜드 공식 채널 및 승인된 광고 범위에 한하여 제공하는 데 동의하며, 모든 생성은 개인 TWINGS 계정의 본인 확인을 거칩니다."
                    className={INPUT}
                  />
                </Field>
              </div>
              <div>
                <button type="submit" className={BUTTON_PRIMARY}>
                  {v2.admin.createPassCta}
                </button>
              </div>
            </OpForm>
          )}
        </Panel>

        <Panel title={`발급된 패스 (${passes.length})`}>
          {passes.length === 0 ? (
            <p className="font-mono text-code opacity-60">발급된 패스가 없습니다.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {passes.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-4 border border-hairline p-4">
                  <div>
                    <p className="text-sm font-semibold">
                      {p.organization_name} · {p.title}
                    </p>
                    <p className="mt-1 font-mono text-code opacity-75">
                      /t/{p.code} · style: {p.style_slug} · 서명 {p.signed_count}/{p.max_seats}명 · 생성 {p.used_count}명 · $
                      {(p.per_seat_fee_usd_cents / 100).toFixed(0)}/인
                    </p>
                  </div>
                  <OpForm op="templatePass.status" back="/admin/brand-workspace/templates" className="flex items-center gap-2">
                    <input type="hidden" name="id" value={p.id} />
                    <select name="status" defaultValue={p.status} className={INPUT}>
                      <option value="draft">draft</option>
                      <option value="active">active</option>
                      <option value="paused">paused</option>
                      <option value="closed">closed</option>
                    </select>
                    <button type="submit" className={BUTTON}>
                      상태 저장
                    </button>
                  </OpForm>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={`인당 $30 생성 과금 내역 (${usages.length})`}>
          {usages.length === 0 ? (
            <p className="font-mono text-code opacity-60">기록된 생성 과금이 없습니다.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {usages.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 font-mono text-xs">
                  <span>
                    /t/{u.pass_code} · {u.signer_name} {u.sns_handle ? `(@${u.sns_handle})` : ''}
                  </span>
                  <span>
                    ${(u.fee_usd_cents / 100).toFixed(0)} ({u.fee_krw.toLocaleString('ko-KR')}원) · {u.billing_status} ·{' '}
                    {formatDate(u.created_at, locale)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </AdminShell>
  );
}
