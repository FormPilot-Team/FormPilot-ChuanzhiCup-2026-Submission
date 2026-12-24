/**
 * How each island game is played, condensed from the games' own instructions (the versions pinned in scripts/island).
 * The AI coach answers 「怎么玩」 from these lines, so they say only what a game really asks the player to do.
 */
export interface IslandHowToPlay {
  /** What the body does in it, short enough for a card. */
  line: string
  play: string
  /** What moves, in plain words. No health claims. */
  body: string
  /** FormPilot's own advice, when a mode may not suit everyone. */
  advice?: string
  /** What people call the game besides its title. */
  names?: string[]
  /** The game itself offers a seated mode. */
  seated?: true
  /** Mostly fingers and palms, or a mode that uses the legs. */
  uses?: 'hands' | 'legs'
}

export const ISLAND_HOW_TO_PLAY: Readonly<Record<string, IslandHowToPlay>> = Object.freeze({
  'english-touch': {
    line: '伸手碰单词，边动边记',
    play: '伸出食指当指针。先看清题目，等“出击”出现，再用指尖去碰正确的图片或单词。可以看英文选图、看中文选英文，也可以听音选词。',
    body: '手臂和手指，练眼手配合', names: ['单词探险'], uses: 'hands',
  },
  'color-match': {
    line: '看准颜色再出手，练反应',
    play: '伸出食指当指针。牌上写着英文颜色词：词的意思和字的颜色一致，就去碰对应的商品；不一致就忍住不碰。',
    body: '手臂和手指，练专注和反应', uses: 'hands',
  },
  racing: {
    line: '身子左右侧倾，抬手就冲刺',
    play: '车会自己往前开。身体轻轻向左或向右侧倾来选路线，双手上举就冲刺，全身模式下踏步可以提速。也可以改用手势或键盘。',
    body: '上身和手臂，全身模式还会动到腿', names: ['体感赛车', '赛车'], uses: 'legs',
  },
  apple: {
    line: '伸手够苹果，肩膀跟着打开',
    play: '把手伸到苹果上停一下，苹果就会落进篮子。可以选坐着玩。',
    body: '肩膀和手臂，向上、向侧面伸展', names: ['摘果子'], seated: true,
  },
  boating: {
    line: '左右划桨，肩和背一起动',
    play: '双手在身前左右交替，像划桨一样向外划开、再收回来，小船就往前走。可以选坐着玩。',
    body: '肩膀和手臂，练左右配合和节奏', names: ['划船'], seated: true,
  },
  archery: {
    line: '拉开弓，胸口也打开了',
    play: '先把双手合在胸前，再拉开弓，稳住瞄准；把拉弦的手收回胸前，箭就射出去。可以选左右手，也可以坐着玩。',
    body: '肩膀和手臂，练稳定', names: ['射箭'], seated: true,
  },
  lion: {
    line: '屈膝、挥臂，舞一回狮子',
    play: '跟着节奏和提示做动作：小幅屈膝再站直，左右挥臂，双臂举起停一会儿再放下。不用跳。',
    body: '腿和手臂，练手脚配合', advice: '膝盖或肩膀不舒服时打开低冲击模式，动作小一点。', names: ['狮阵', '舞狮'], uses: 'legs',
  },
  wanwu: {
    line: '一件件归位，手眼一起动',
    play: '张开手靠近物品，握拳抓起来，移到对应的箱子上，再张开手放下。有“匠心小屋”和“四季衣橱”两个场景，每局整理十件。没有摄像头时也可以直接点屏幕。',
    body: '手臂和手掌，练分辨和归类', uses: 'hands',
  },
  rhythm: {
    line: '跟着鼓点抬脚踏步',
    play: '跟着音乐接住落下来的音块。踏步模式：音块到线时抬起同一侧的脚。手势模式：张开或移动同一侧的手掌。开始前先站好位置，跟着示范做三拍热身。速度和难度都能调，也可以在音乐工坊里导入自己的音乐。',
    body: '踏步模式活动腿，手势模式活动手臂和手掌，练节奏',
    advice: '弹跳关要双脚轻轻跳起，膝盖或脚踝不舒服时选日常关或手势模式。', uses: 'legs',
  },
  'star-defense': {
    line: '手掌开飞船，手指来开火',
    play: '把一只手举到胸前，左右移动手掌，飞船跟着走。抬一下食指打一发，六发打完，抬一下小指装填。陨石要打两发。第一次玩会先带你练一遍动作，打完一波抬起食指就继续。可以坐着玩。',
    body: '手掌和手指，练手指分开用力和眼手配合', advice: '手腕或手指不舒服时，打一波就歇一歇。', names: ['星防'], seated: true, uses: 'hands',
  },
})
