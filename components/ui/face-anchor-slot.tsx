'use client';

import styles from './tokens.module.css';

export interface FaceAnchorSlotProps {
  state: 'empty' | 'registered';
  avatarSrc?: string;
  avatarAlt?: string;
  label?: string;
  helperText?: string;
  statusLabel?: string;
  /** Forces the hover/focus Replace & Remove overlay visible for visual QA inspection. */
  forceHover?: boolean;
  onUpload?: () => void;
  onReplace?: () => void;
  onRemove?: () => void;
  size?: 'md' | 'sm';
  className?: string;
}

/**
 * Canonical TWINGS v2.1 Face-Anchor Upload Slot (`docs/design/DESIGN_SYSTEM.md` §4).
 * Standardizes the 3 states of user portrait binding:
 * 1) Empty guide  2) Registered circular avatar + active #FF58AE ring  3) Hover/focus Replace & Remove.
 */
export function FaceAnchorSlot({
  state,
  avatarSrc,
  avatarAlt = '등록된 내 얼굴 정면 사진',
  label,
  helperText,
  statusLabel,
  forceHover = false,
  onUpload,
  onReplace,
  onRemove,
  size = 'md',
  className,
}: FaceAnchorSlotProps) {
  const isRegistered = state === 'registered' && Boolean(avatarSrc);

  return (
    <div
      className={[styles.faceAnchorRoot, className].filter(Boolean).join(' ')}
      data-size={size}
      data-state={isRegistered ? 'registered' : 'empty'}
      data-force-hover={forceHover ? 'true' : undefined}
    >
      <div className={styles.faceAnchorRing}>
        {isRegistered ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={avatarSrc}
              alt={avatarAlt}
              className={styles.faceAnchorImg}
            />
            <div className={styles.faceAnchorActions}>
              <button
                type="button"
                className={styles.faceAnchorActionBtn}
                onClick={onReplace}
              >
                교체
              </button>
              <button
                type="button"
                className={styles.faceAnchorActionBtn}
                data-action="remove"
                onClick={onRemove}
              >
                삭제
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className={styles.faceAnchorEmptyBtn}
            onClick={onUpload}
            aria-label={label ?? '내 얼굴 사진 올리기'}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="8.5" r="3.5" />
              <path d="M5.5 19.5c1.4-3.2 4-4.7 6.5-4.7s5.1 1.5 6.5 4.7" strokeLinecap="round" />
            </svg>
            <span className={styles.faceAnchorPlus} aria-hidden="true">+</span>
          </button>
        )}
      </div>

      <div className={styles.faceAnchorCopy}>
        <div className={styles.faceAnchorTitleRow}>
          <span className={styles.faceAnchorLabel}>
            {label ?? (isRegistered ? '내 얼굴 연결됨' : '내 얼굴 사진 등록')}
          </span>
          {statusLabel && (
            <span className={styles.faceAnchorBadge} data-registered={isRegistered ? 'true' : undefined}>
              {statusLabel}
            </span>
          )}
        </div>
        {helperText && <span className={styles.faceAnchorHelper}>{helperText}</span>}
      </div>
    </div>
  );
}
