import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'UserGroupMembership';
export const pluginName = 'User Group Membership';
export const description = 'Join or leave a user group from its details panel.';
export const category: PluginCategory = 'people';
export const defaultEnabled = false;
export const settings = {} as const satisfies SettingsSchema;
