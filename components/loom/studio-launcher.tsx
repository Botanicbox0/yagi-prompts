'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

interface ScreenOption {
  id: string;
  titleKo: string;
  routePattern: string;
  samplePath: string;
  surface: string;
}

interface FounderCommentItem {
  id: string;
  screenId: string;
  screenTitleKo: string;
  routePattern: string;
  author: string;
  text: string;
}

const SURFACE_LABEL: Record<string, string> = {
  'consumer-public': '개인 공개',
  'consumer-app': '개인 앱',
  brand: '브랜드 스튜디오',
  admin: '어드민',
  shared: '외부 공유',
};

export function LoomStudioLauncher({
  screens,
  localStudio,
}: {
  screens: ScreenOption[];
  localStudio: boolean;
}) {
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedScreenId, setSelectedScreenId] = useState<string>(screens[0]?.id ?? 'consumer-video-catalog');
  const [brief, setBrief] = useState('');
  const [runAstra, setRunAstra] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [comments, setComments] = useState<FounderCommentItem[] | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);

  if (!localStudio) return null;

  const filteredScreens = query.trim()
    ? screens.filter((s) => {
        const q = query.trim().toLowerCase();
        return (
          s.titleKo.toLowerCase().includes(q) ||
          s.routePattern.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q)
        );
      })
    : screens;

  const loadComments = async () => {
    setLoadingComments(true);
    try {
      const res = await fetch('/api/loom?comments=1', { cache: 'no-store' });
      const data = (await res.json()) as { founderComments?: FounderCommentItem[] };
      setComments(Array.isArray(data.founderComments) ? data.founderComments : []);
    } catch {
      setComments([]);
    } finally {
      setLoadingComments(false);
    }
  };

  const openCreateModal = () => {
    setNotice(null);
    setModalOpen(true);
    if (comments === null) void loadComments();
  };

  const runStudioAction = async (
    action: 'export-html' | 'sync-fig',
    busyLabel: string,
    doneLabel: string,
  ) => {
    setBusyAction(busyLabel);
    setNotice(null);
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, open: true }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setNotice({ tone: 'err', text: data.error || '실행 중 오류가 발생했습니다.' });
      } else {
        setNotice({ tone: 'ok', text: doneLabel });
      }
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : '요청 실패' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedScreenId || !brief.trim()) return;
    setBusyAction(runAstra ? '4시안 + GPT Astra 6.3 생성 중...' : '4시안 스캐폴딩 중...');
    setNotice(null);
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          screenId: selectedScreenId,
          brief: brief.trim(),
          runAstra,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; href?: string; error?: string };
      if (!res.ok || !data.ok || !data.href) {
        setNotice({ tone: 'err', text: data.error || '스터디 생성에 실패했습니다.' });
        return;
      }
      setModalOpen(false);
      setBrief('');
      router.push(data.href);
      router.refresh();
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : '스터디 생성 실패' });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <>
      <div data-loom-studio-actions className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          data-loom-open-create
          disabled={Boolean(busyAction)}
          onClick={openCreateModal}
          className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-50"
        >
          + 새 4시안 스케치
        </button>
        <button
          type="button"
          data-loom-sync-openpencil
          disabled={Boolean(busyAction)}
          onClick={() =>
            void runStudioAction(
              'sync-fig',
              'OpenPencil 07 보드 동기화 중...',
              'OpenPencil `🧪 07 · LOOM 4시안 비교` 보드를 열어 동기화했습니다.',
            )
          }
          className="inline-flex min-h-10 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-4 text-xs font-semibold text-white transition-colors hover:border-white/35 disabled:opacity-50"
        >
          OpenPencil에 띄우기
        </button>
        <button
          type="button"
          data-loom-export-html
          disabled={Boolean(busyAction)}
          onClick={() =>
            void runStudioAction(
              'export-html',
              '오프라인 단독 HTML 생성 중...',
              '단독 HTML(`twings-loom.html`)을 생성해 브라우저로 열었습니다.',
            )
          }
          className="inline-flex min-h-10 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-4 text-xs font-semibold text-[#E4E4E7] transition-colors hover:border-white/35 disabled:opacity-50"
        >
          단독 HTML 열기
        </button>
      </div>

      {busyAction ? (
        <div className="rounded-xl border border-[#FF58AE]/35 bg-[#FF58AE]/10 px-4 py-3 text-xs font-medium text-[#FFD4EB]">
          ⏳ {busyAction} (완료되면 자동으로 열립니다)
        </div>
      ) : null}

      {notice ? (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.tone === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="새 4시안 스케치 만들기"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#101013] p-6 text-[#EFEFF1] shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#FF58AE]">
                  TWINGS LOOM · Zero-Terminal Create
                </p>
                <h2 className="mt-1 text-lg font-bold text-white">새 4시안 프론트 스케치 만들기</h2>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  본체 코드·테스트를 건드리지 않고 A·B·C + D(GPT Astra 6.3) 4개 시안을 2~3분 안에 띄웁니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full border border-white/[0.12] px-3 py-1 text-xs text-[#A1A1AA] hover:text-white"
              >
                닫기
              </button>
            </div>

            {/* OpenPencil unresolved founder comments */}
            <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#08080A] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">OpenPencil 내 코멘트에서 바로 불러오기</span>
                <button
                  type="button"
                  onClick={() => void loadComments()}
                  className="text-[11px] text-[#A1A1AA] hover:text-white"
                >
                  {loadingComments ? '불러오는 중...' : '새로고침'}
                </button>
              </div>
              {loadingComments ? (
                <p className="mt-2 text-xs text-[#71717A]">twings-atlas.fig 코멘트를 확인하고 있습니다...</p>
              ) : comments && comments.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {comments.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedScreenId(c.screenId);
                        setBrief(c.text);
                      }}
                      className="max-w-full rounded-xl border border-white/[0.1] bg-[#17171C] px-3 py-2 text-left text-xs transition-colors hover:border-[#FF58AE]/60"
                    >
                      <div className="font-semibold text-white">
                        {c.screenTitleKo} <span className="font-mono text-[10px] text-[#A1A1AA]">{c.routePattern}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-[#A1A1AA]">{c.text}</p>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-[11px] text-[#71717A]">
                  미해결 대표 코멘트가 없거나 OpenPencil 파일이 아직 비어 있습니다. 아래에서 화면을 직접 고르세요.
                </p>
              )}
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-white" htmlFor="loom-screen-search">
                  1. 대상 화면 고르기 ({screens.length}개 등록 화면)
                </label>
                <input
                  id="loom-screen-search"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="화면 이름 또는 경로 검색 (예: Twing Studio, 프로필, /ko/video, 브랜드)"
                  className="w-full rounded-xl border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-xs text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
                />
                <select
                  value={selectedScreenId}
                  onChange={(e) => setSelectedScreenId(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-xs text-white focus:border-[#FF58AE] focus:outline-none"
                >
                  {filteredScreens.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{SURFACE_LABEL[s.surface] ?? s.surface}] {s.titleKo} ({s.routePattern})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-white" htmlFor="loom-brief-input">
                  2. 어떻게 바꾸고 싶으신가요?
                </label>
                <textarea
                  id="loom-brief-input"
                  rows={3}
                  required
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  placeholder="예: 상단 복잡한 설명을 걷어내고 다크 UI로 바로 프롬프트 바와 레퍼런스 첨부 경험이 보이게 만들고 싶음."
                  className="w-full rounded-xl border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-xs leading-relaxed text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#08080A] px-3.5 py-3 text-xs text-[#E4E4E7]">
                <input
                  type="checkbox"
                  checked={runAstra}
                  onChange={(e) => setRunAstra(e.target.checked)}
                  className="size-4 accent-[#FF58AE]"
                />
                <span>
                  <strong className="text-[#FF58AE]">D안 · GPT Astra 6.3 (Ultra)</strong> 즉시 자동 생성 (한국어 문구 픽스처 고정)
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-10 rounded-full border border-white/[0.14] px-4 text-xs font-medium text-[#D4D4D8] hover:text-white"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyAction) || !brief.trim()}
                  className="min-h-10 rounded-full bg-[#FF58AE] px-6 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-40"
                >
                  {busyAction ? busyAction : '4시안 생성 시작'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
