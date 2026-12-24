import slick from './i-use-slick.webp';

function slackPreset(key: string, name: string, hash: string, artist?: string) {
  return {
    id: 'slack:' + key,
    label: artist ? `${name} · Art by ${artist}` : name,
    url: `https://a.slack-edge.com/bv1-13/${key}-landscape-${hash}.jpg`,
  };
}

export const SLACK_BACKGROUND_PRESETS = [
  slackPreset('living_room', 'Living Room', 'ea70655', 'Haley Tippmann'),
  slackPreset('remote_work', 'Remote Work', '61a60cf', 'Hudson Christie'),
  slackPreset('tokyo_sight', 'Tokyo Sight', 'b23f4fe', 'Luis Mendo'),
  slackPreset('gym', 'Gym', 'd6688b4', 'Hudson Christie'),
  slackPreset('home', 'Home', 'bc4eff4'),
  slackPreset('office', 'Office', '8beb3e5'),
] as const;

export const BACKGROUND_PRESETS = [
  ...SLACK_BACKGROUND_PRESETS,
  { id: 'slick:i-use-slick', label: 'I use Slick', url: slick },
] as const;
