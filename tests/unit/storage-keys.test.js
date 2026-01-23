/**
 * Tests for storage key constants
 */
import { STORAGE_KEYS } from '../../src/utils/storage-keys.js';

describe('Storage Keys', () => {
  test('should have all required storage keys', () => {
    expect(STORAGE_KEYS.PROVIDERS).toBe('pagesage_providers');
    expect(STORAGE_KEYS.ACTIVE_PROVIDER_ID).toBe('pagesage_active_provider_id');
    expect(STORAGE_KEYS.PRESET_PROVIDER_ID).toBe('pagesage_preset_provider_id');
    expect(STORAGE_KEYS.PREFERRED_LANGUAGE).toBe('pagesage_preferred_language');
    expect(STORAGE_KEYS.INCLUDE_DOMAINS).toBe('pagesage_include_domains');
    expect(STORAGE_KEYS.EXCLUDE_DOMAINS).toBe('pagesage_exclude_domains');
    expect(STORAGE_KEYS.CHAT_HISTORIES).toBe('pagesage_chat_histories');
    expect(STORAGE_KEYS.HISTORY_TAGS).toBe('pagesage_history_tags');
    expect(STORAGE_KEYS.USER_PERSONA).toBe('pagesage_user_persona');
    expect(STORAGE_KEYS.PANEL_POSITION).toBe('pagesage_panel_position');
    expect(STORAGE_KEYS.QUICK_SUMMARY_PROMPT).toBe('pagesage_quick_summary_prompt');
    expect(STORAGE_KEYS.TTS_PROVIDERS).toBe('pagesage_tts_providers');
    expect(STORAGE_KEYS.ACTIVE_TTS_PROVIDER_ID).toBe('pagesage_active_tts_provider_id');
    expect(STORAGE_KEYS.PANEL_SAVED_POSITION).toBe('pagesage_panel_saved_position');
    expect(STORAGE_KEYS.PANEL_SAVED_SIZE).toBe('pagesage_panel_saved_size');
  });

  test('should have consistent naming pattern', () => {
    Object.values(STORAGE_KEYS).forEach(key => {
      expect(key).toMatch(/^pagesage_/);
    });
  });
});
