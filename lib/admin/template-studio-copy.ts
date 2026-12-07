import type { Dictionary } from '@/lib/i18n/dictionaries';
import { USE_CASES } from '@/lib/prompts/schemas';
import { useCaseLabel } from '@/components/prompts/labels';
import type { AdminTemplateStudioProps } from '@/components/admin/admin-template-studio';

/** Builds plain, browser-safe dictionary props for `AdminTemplateStudio` across Server Components. */
export function buildAdminStudioCopy(dict: Dictionary): AdminTemplateStudioProps['copy'] {
  const useCaseLabels: Record<string, string> = {};
  for (const val of USE_CASES) {
    useCaseLabels[val] = useCaseLabel(dict, val);
  }
  return {
    admin: dict.admin,
    templatesAspects: dict.templates.aspects,
    useCaseLabels,
    templateLook: dict.templateLook,
    editSheetSlots: dict.editSheet.slots,
    editSheetLocks: dict.editSheet.locks,
    editSheetShotOne: dict.editSheet.shotOne,
    editSheetShotRange: dict.editSheet.shotRange,
  };
}
