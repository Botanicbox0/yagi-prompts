import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import { isLoomLabOpen, isLoomLocalStudioAllowed } from '@/lib/loom/access';
import { formatLoomSelectionSummary, resolveLoomPicks } from '@/lib/loom/types';
import { listLoomStudies } from '@/components/loom/registry';
import { LoomStudioLauncher } from '@/components/loom/studio-launcher';

export const dynamic = 'force-dynamic';

export default async function LoomIndexPage() {
  if (!isLoomLabOpen()) notFound();
  const studies = listLoomStudies();
  const host = (await headers()).get('host');
  const localStudio = isLoomLocalStudioAllowed(process.env, host);
  const screenOptions = SCREEN_ATLAS.filter(
    (s) => s.status !== 'legacy' && !s.id.startsWith('admin-loom-'),
  ).map((s) => ({
    id: s.id,
    titleKo: s.title.ko,
    routePattern: s.routePattern,
    samplePath: s.samplePath,
    surface: s.surface,
  }));

  return (
    <main data-loom-index className="min-h-screen bg-[#08080A] px-5 py-12 text-[#EFEFF1] sm:px-8">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="space-y-5 border-b border-white/[0.08] pb-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs tracking-wider text-[#FF58AE] uppercase">
                TWINGS LOOM · Desktop & In-App 4-Variant Studio
              </p>
              <h1 className="text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">
                우리 코드 위에서 바로 고르는 4시안 스케치 랩
              </h1>
              <p className="text-sm leading-relaxed text-[#A1A1AA]">
                터미널 명령어 없이 실제 TWINGS 토큰·폰트·컴포넌트로 4개 시안(A·B·C + D GPT Astra 6.3)을 띄워
                비교하고, OpenPencil 보드나 오프라인 단독 HTML로도 바로 공유합니다.
              </p>
            </div>
            <a
              href="/ko"
              className="inline-flex min-h-10 items-center rounded-full border border-white/[0.14] px-4 text-xs font-medium text-[#E4E4E7] hover:border-white/35"
            >
              실제 TWINGS로 이동 ↗
            </a>
          </div>

          <LoomStudioLauncher screens={screenOptions} localStudio={localStudio} />
        </header>

        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-white">진행 중인 시안 스터디 ({studies.length})</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {studies.map((study) => {
              const picks = resolveLoomPicks(study);
              const statusLabel =
                study.status === 'selected'
                  ? formatLoomSelectionSummary(picks.desktop, picks.mobile)
                  : '4시안 비교 중';
              return (
              <a
                key={study.slug}
                href={`/loom/${study.slug}`}
                data-loom-study-link={study.slug}
                className="group block rounded-2xl border border-white/[0.09] bg-[#101013] p-6 transition-colors hover:border-[#FF58AE]/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[#A1A1AA]">{study.samplePath}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      study.status === 'selected'
                        ? 'bg-[#FF58AE]/20 text-[#FF58AE]'
                        : 'bg-white/[0.08] text-[#D4D4D8]'
                    }`}
                  >
                    {statusLabel}
                  </span>
                </div>
                <h3 className="mt-3 text-lg font-bold tracking-tight text-white group-hover:text-[#FF58AE]">
                  {study.title}
                </h3>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#A1A1AA]">{study.brief}</p>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {study.variants.map((v) => (
                    <span
                      key={v.id}
                      className={`rounded-full border px-2.5 py-1 text-[11px] ${
                        v.engine === 'astra-6.3'
                          ? 'border-[#FF58AE]/35 bg-[#FF58AE]/10 text-[#FFD4EB]'
                          : 'border-white/[0.08] bg-[#17171C] text-[#D4D4D8]'
                      }`}
                    >
                      {v.id} · {v.engine === 'astra-6.3' ? 'Astra 6.3' : v.label}
                    </span>
                  ))}
                </div>
              </a>
              );
            })}
          </div>
        </section>

        <details className="rounded-2xl border border-white/[0.08] bg-[#101013] px-5 py-4">
          <summary className="cursor-pointer text-xs font-semibold text-[#A1A1AA] hover:text-white">
            터미널 · AI 에이전트용 CLI 명령어 보기
          </summary>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-[#08080A] p-4 font-mono text-xs leading-relaxed text-[#D4D4D8]">
{`# 바탕화면 1클릭 앱 설치 / 실행
npm run loom -- install-app
npm run loom -- open

# 새 4시안 스터디 + Astra 6.3(D안) 자동 생성
npm run loom -- new <study-slug> --screen <screenId> --brief "수정 의도" --astra

# 서버 없이 열리는 오프라인 HTML 내보내기 / OpenPencil 🧪 07 보드 동기화
npm run loom -- export --open
npm run loom -- fig --open

# 선택 시안 확정 및 TASTE.md 기록
npm run loom -- pick <study-slug> D --why "선택 이유와 버린 시안 근거"`}
          </pre>
        </details>
      </div>
    </main>
  );
}
