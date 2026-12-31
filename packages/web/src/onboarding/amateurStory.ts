export interface AmateurStoryScene {
  id: string;
  copy: string;
  action: string;
  cue: string;
  imageA: string;
  imageB: string;
  imageC?: string;
  cueC?: string;
  playerReplies?: readonly string[];
}
const frames = (number: string) => ({
  imageA: `/onboarding/amateur/scene-${number}-a.webp`,
  imageB: `/onboarding/amateur/scene-${number}-b.webp`,
});
export const amateurStoryScenes: readonly AmateurStoryScene[] = [
  {
    id: 'greeting',
    ...frames('01'),
    copy: 'Ты снова приходишь на коробку. У борта стоит знакомый Logan. Мужчина замечает тебя.\n\n– Ну что, поздравляю, ты справился. Выбить {unlockGoalsRequired} не каждый может.',
    cue: 'Мужчина замечает тебя.',
    action: 'Вы обещали поговорить',
  },
  {
    id: 'memory',
    playerReplies: ['– А почему вы тогда остановились?'],
    ...frames('02'),
    copy: '– Да, спрашивай.\n\n– А почему вы тогда остановились?\n\nМужчина смотрит на лёд.\n\n– Все уже ушли, а ты остался ещё на один бросок. Я сам раньше так задерживался. Знаешь, когда домой пора, устал, но ещё хочется парочку шайб закинуть.',
    cue: 'смотрит на лёд.',
    action: 'Вы тоже играли?',
  },
  {
    id: 'introduction',
    ...frames('03'),
    copy: '– Нуу... Как-нибудь расскажу. Может быть...\n\nОн смотрит тебе в глаза.\n\n– Владимир Арсеньевич. Можешь звать Арсеничем, тут все меня так зовут.\n\nОн протягивает руку.',
    cue: 'Он протягивает руку.',
    action: 'Пожать руку',
  },
  {
    id: 'professional-arena',
    playerReplies: ['– Значит, теперь туда?'],
    imageC: '/onboarding/amateur/scene-04-c.webp',
    cueC: 'тебе пока рано',
    ...frames('04'),
    copy: 'Ты вспоминаешь большую арену над городом.\n\n– Значит, теперь туда?\n\n– Погоди, туда тебе пока рано. Там настоящие профи. Есть одно место неподалёку, как раз для твоего уровня. Но сначала заедем ко мне в гараж.',
    cue: 'Ты вспоминаешь',
    action: 'Поехать с ним',
  },
  {
    id: 'garage-trip',
    ...frames('07'),
    copy: 'Вы садитесь в Logan. За окном мелькают фонари и заснеженные дома.\n\n– Ты уже не новичок. У любителей игра посерьёзнее. В одной толстовке далеко не уедешь.\n\nLogan останавливается у гаража.',
    cue: 'Logan останавливается у гаража.',
    action: 'Зайти в гараж',
  },
  {
    id: 'uniform-gift',
    ...frames('08'),
    copy: 'Арсенич включает свет и достаёт красно-синюю форму. Рядом кладёт шлем.\n\n– Держи. Теперь будешь выходить на лёд в форме.\n\nОн передаёт тебе сложенный комплект.',
    cue: 'Он передаёт тебе сложенный комплект.',
    action: 'Принять форму',
  },
  {
    id: 'equipment-gift',
    ...frames('09'),
    copy: 'На верстаке стоят коробка с коньками и ящик энергии. Рядом лежит клюшка, завёрнутая в бумагу.\n\n– Это тоже тебе. Инвентарь пригодится в дуэлях и турнирах. Без него играть гораздо сложнее.\n\nАрсенич пододвигает коробки ближе.\n\n– Поехали на стадион',
    cue: 'Арсенич пододвигает коробки ближе.',
    action: 'Сесть в Logan',
  },
  {
    id: 'amateur-stadium',
    ...frames('05'),
    copy: 'Вы заходите на крытый любительский стадион. Над льдом горят прожекторы, на трибунах слышны голоса. Идёт матч.\n\nАрсенич показывает на калитку.\n\n– Вот сюда. Тут любители играют. Кажется, что ты вполне можешь соревноваться с ними.',
    cue: 'показывает на калитку.',
    action: 'Думаете, справлюсь?',
  },
  {
    id: 'invitation',
    ...frames('06'),
    copy: '– Попробуй. На льду и узнаем.\n\nАрсенич открывает калитку в борту.\n\n– Давай, не стесняйся. Покажи что умеешь. Посмотрю на тебя в деле.',
    cue: 'открывает калитку в борту.',
    action: 'Отправиться на лёд',
  },
];

export function getAmateurStoryScenes(unlockGoalsRequired: number, starterSet = false): readonly AmateurStoryScene[] {
  const story = amateurStoryScenes.map(scene => ({
    ...scene, copy: scene.copy.replace('{unlockGoalsRequired}', String(unlockGoalsRequired)),
  }));
  if (!starterSet) return story;
  return [
    ...story.slice(0, 6),
    {
      id: 'teammate', imageA: frames('08').imageB, imageB: '/onboarding/amateur/teammate.webp',
      copy: 'В гараж заглядывает парень в красной форме.\n\n– В любителях одному не справиться. Вот я и нашёл тебе напарника. Знакомься, это твой вратарь!',
      cue: 'в красной форме.', action: 'Познакомиться',
    },
    {
      id: 'equipment-gift', imageA: '/onboarding/amateur/teammate.webp', imageB: '/onboarding/amateur/team-kit.webp',
      copy: 'Арсенич выкладывает на верстак два комплекта.\n\n– Тебе клюшку и коньки, ему коньки и защиту. Спортпитание на двоих. Комплекты найдёшь в раздевалке. Там и подберёшь экипировку для обоих.',
      cue: 'два комплекта.', action: 'Забрать комплекты',
    },
    {
      id: 'invitation', ...frames('06'),
      copy: 'Арсенич открывает калитку.\n\n– Ну что, пора в дуэли? Выбирай соперника!',
      cue: 'открывает калитку.', action: 'В дуэли',
    },
  ];
}
