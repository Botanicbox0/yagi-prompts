import { notFound } from 'next/navigation';
import { isLoomLabOpen } from '@/lib/loom/access';
import { listLoomStudies } from '@/components/loom/registry';

export const dynamic = 'force-dynamic';

export default function LoomIndexPage() {
  if (!isLoomLabOpen()) notFound();
  const studies = listLoomStudies();

  return (
    <main data-loom-index className="min-h-screen bg-[#08080A] px-5 py-14 text-[#EFEFF1] sm:px-8">
      <div className="mx-auto max-w-5xl space-y-10">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-8">
          <div className="max-w-2xl space-y-2.5">
            <p className="font-mono text-xs tracking-wider text-[#FF58AE] uppercase">
              TWINGS LOOM · In-App 4-Variant Lab
            </p>
            <h1 className="text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">
              우리 코드 위에서 바로 고르는 4시안 스케치 랩
            </h1>
            <p className="text-sm leading-relaxed text-[#A1A1AA]">
              별도 디자인 툴 없이 실제 TWINGS 토큰·폰트·컴포넌트 그대로 4개 프론트 시안(A·B·C + D GPT Astra 6.3)을
              띄워 비교합니다. 선택된 1개만 본선 코드·테스트·PR로 승격합니다.
            </p>
          </div>
          <a
            href="/ko"
            className="inline-flex min-h-10 items-center rounded-full border border-white/[0.14] px-4 text-xs font-medium text-[#E4E4E7] hover:border-white/35"
          >
            실제 TWINGS로 이동 ↗
          </a>
        </header>

        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-white">진행 중인 시안 스터디 ({studies.length})</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {studies.map((study) => (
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
                    {study.status === 'selected' ? `${study.selectedVariant}안 확정` : '4시안 비교 중'}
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
                      className="rounded-full border border-white/[0.08] bg-[#17171C] px-2.5 py-1 text-[11px] text-[#D4D4D8]"
                    >
                      {v.id} · {v.engine === 'astra-6.3' ? 'Astra 6.3' : v.label}
                    </span>
                  ))}
                </div>
              </a>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#101013] p-6">
          <h2 className="text-sm font-semibold text-white">새 4시안 스터디 시작 명령어</h2>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-[#08080A] p-4 font-mono text-xs leading-relaxed text-[#D4D4D8]">
{`# 1) 새 스터디 스캐폴딩 + Astra 6.3(D안) 자동 생성
npm run loom -- new <study-slug> --screen <screenId> --brief "수정 의도" --astra

# 2) 브라우저에서 비교 (4시안 2x2 / 2시안 비교 / 1:1 단독 / 모바일 토글)
http://localhost:3000/loom/<study-slug>

# 3) 선택한 시안과 버린 이유를 TASTE.md SSOT에 기록
npm run loom -- pick <study-slug> D --why "선택 이유와 버린 시안 근거"`}
          </pre>
        </section>
      </div>
    </main>
  );
}
