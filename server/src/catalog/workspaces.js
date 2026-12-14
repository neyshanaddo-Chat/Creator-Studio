/** The specialist workspaces. Status reflects what is actually built. */
export const WORKSPACES = [
  { id: 'character', name: 'Character Design', phase: 2, status: 'available', assetTypes: ['character', 'illustration', 'image'], exportFormats: ['png', 'jpeg', 'webp', 'json', 'svg', 'zip'] },
  { id: 'graphic', name: 'Graphic Design', phase: 2, status: 'available', assetTypes: ['design', 'logo', 'image', 'illustration', 'icon', 'template', 'background', 'texture', 'palette', 'font'], exportFormats: ['png', 'jpeg', 'webp', 'svg', 'pdf', 'json'] },
  { id: 'website', name: 'Website Design', phase: 2, status: 'available', assetTypes: ['website', 'source', 'ui-component', 'image'], exportFormats: ['html', 'zip', 'react', 'json'] },
  { id: 'app', name: 'App Design', phase: 3, status: 'available', assetTypes: ['app-design', 'ui-component', 'source', 'icon', 'image'], exportFormats: ['html', 'zip', 'react', 'tokens', 'json'] },
  { id: 'music', name: 'Music Studio', phase: 3, status: 'available', assetTypes: ['music-project', 'music', 'audio'], exportFormats: ['wav', 'stems', 'mid', 'json', 'mp3 (from providers)'] },
  { id: 'video', name: 'Video Studio', phase: 3, status: 'available', assetTypes: ['video-project', 'video', 'animation'], exportFormats: ['mp4', 'webm', 'gif', 'srt', 'storyboard zip', 'json'] },
  { id: 'image', name: 'Image Studio', phase: 3, status: 'available', assetTypes: ['photo-edit', 'image', 'background', 'texture'], exportFormats: ['png', 'jpeg', 'webp', 'json'] },
  { id: 'marketing', name: 'Marketing Studio', phase: 3, status: 'available', assetTypes: ['campaign', 'design', 'image'], exportFormats: ['png', 'jpeg', 'pdf', 'zip bundle', 'ics', 'csv', 'json'] },
  { id: 'game', name: 'Game Studio', phase: 4, status: 'available', assetTypes: ['game-project', 'icon', 'image'], exportFormats: ['roblox (rojo project + rbxlx)', 'rbxlx', 'web (html zip)', 'json'] },
];
export const WORKSPACE_IDS = WORKSPACES.map((w) => w.id);
