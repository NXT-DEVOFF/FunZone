import {
  Activity, Award, Bot, Brain, Circle, CircleDot, Clapperboard, Crown, Disc3, Flame, Gamepad2, Hand,
  Joystick, Lightbulb, Lock, Music2, Puzzle, Shield, Sparkles, Target, Trophy, Users, Zap,
} from 'lucide-react';

const ICONS = {
  brain: Brain,
  gamepad: Gamepad2,
  music: Music2,
  circle: Circle,
  users: Users,
  flame: Flame,
  target: Target,
  joystick: Joystick,
  trophy: Trophy,
  sparkles: Sparkles,
  zap: Zap,
  shield: Shield,
  bot: Bot,
  rps: Hand,
  riddle: Lightbulb,
  memory: Puzzle,
  reflex: Zap,
  tictactoe: CircleDot,
  disc: Disc3,
  crown: Crown,
  award: Award,
  activity: Activity,
  clapper: Clapperboard,
  lock: Lock,
};

export default function DynamicIcon({ name, size = 20, ...props }) {
  const Icon = ICONS[name] || Sparkles;
  return <Icon size={size} {...props} />;
}
