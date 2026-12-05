/**
 * 「这段输入该用哪个读取函数」的离线测试：不需要网络、不需要服务、不需要歌单。
 *
 * 为什么要有它：网易云的用户主页链接（music.163.com/#/user/home?id=…）里那个 id 是
 * **用户 id**，不是歌单 id。netease.match() 早就把它标成了 kind: 'user'，
 * fetchFavorites() 也早就写好了，但 loadSide() 一直没看 kind，只管调 fetchPlaylist ——
 * 于是粘用户主页会 404，或者撞上一个同号的陌生歌单，给出完全不相干的结果。
 * README、使用说明和界面提示都在承诺这个功能，所以它坏了很久也没人发现。
 *
 * 这里验三件事：
 *   1) parseInput() 真的把用户主页认成 kind: 'user'（认错了后面全白搭）
 *   2) pickLoader() 看到 kind: 'user' 就走 fetchFavorites，其余走 fetchPlaylist
 *   3) fetchFavorites 是**按方法调用**的（网易云那份内部用了 this.fetchPlaylist），
 *      拆出来单独调用会丢 this —— 所以这里用假平台把 this 绑定也钉死
 *
 * 用法：node _dev/loader-check.mjs
 */
import { pickLoader } from '../server.mjs';
import { parseInput } from '../platforms/index.mjs';
import netease from '../platforms/netease.mjs';
import qq from '../platforms/qq.mjs';
import kugou from '../platforms/kugou.mjs';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}   ${extra}`); }
}

/* ---------------- 1. 输入识别 ---------------- */
console.log('\n【1】网易云用户主页被认成 kind: user');
{
  const hit = parseInput('https://music.163.com/#/user/home?id=309183355');
  ok('用户主页链接 → { netease, kind: user, id }',
    hit && !Array.isArray(hit) && hit.platform === 'netease' && hit.kind === 'user' && hit.id === '309183355',
    JSON.stringify(hit));

  const share = parseInput('分享歌单: 某某的歌单 https://music.163.com/#/user/home?id=309183355');
  ok('整段分享文案里的用户主页也认得出来（先抠地址再识别）',
    share && share.kind === 'user' && share.id === '309183355', JSON.stringify(share));

  const pl = parseInput('https://music.163.com/playlist?id=429241928');
  ok('普通歌单链接不会被误认成用户主页', pl && pl.kind !== 'user', JSON.stringify(pl));

  const digits = parseInput('429241928');
  ok('纯数字仍然是「三家挨个试」的候选列表', Array.isArray(digits) && digits.length === 3, JSON.stringify(digits));
}

/* ---------------- 2. 选哪个读取函数 ---------------- */
console.log('\n【2】pickLoader 按 kind 选函数');
{
  const calls = [];
  const fake = {
    fetchPlaylist: async (id) => { calls.push(['playlist', id]); return { via: 'playlist', id }; },
    fetchFavorites: async (id) => { calls.push(['favorites', id]); return { via: 'favorites', id }; },
  };

  calls.length = 0;
  const r1 = await pickLoader(fake, { platform: 'netease', kind: 'user', id: '309183355' })('309183355');
  ok('kind=user 走 fetchFavorites',
    calls.length === 1 && calls[0][0] === 'favorites' && r1.via === 'favorites', JSON.stringify(calls));

  calls.length = 0;
  const r2 = await pickLoader(fake, { platform: 'netease', kind: 'auto', id: '429241928' })('429241928');
  ok('kind=auto 走 fetchPlaylist',
    calls.length === 1 && calls[0][0] === 'playlist' && r2.via === 'playlist', JSON.stringify(calls));

  calls.length = 0;
  const r3 = await pickLoader({ fetchPlaylist: fake.fetchPlaylist }, { platform: 'qq', kind: 'user', id: '1' })('1');
  ok('平台没有 fetchFavorites 时退回 fetchPlaylist（QQ / 酷狗）',
    calls.length === 1 && calls[0][0] === 'playlist' && r3.via === 'playlist', JSON.stringify(calls));

  calls.length = 0;
  pickLoader(fake, { platform: 'netease', kind: 'short', id: '' });
  ok('没有 id 的候选（短链 / 认不出）不会误调 fetchFavorites',
    !calls.some((c) => c[0] === 'favorites'), JSON.stringify(calls));
}

/* ---------------- 3. this 绑定 ---------------- */
console.log('\n【3】fetchFavorites 的 this 绑在平台对象上');
{
  const platform = {
    tag: 'fake',
    fetchPlaylist: async () => ({ via: 'playlist' }),
    async fetchFavorites(id) { return { via: 'favorites', id, bound: this === platform }; },
  };
  const r = await pickLoader(platform, { platform: 'netease', kind: 'user', id: '7' })('7');
  ok('this 没丢（网易云那份内部要靠 this.fetchPlaylist 接着取歌单）', r.bound === true, JSON.stringify(r));
}

/* ---------------- 4. 真适配器的形状 ---------------- */
console.log('\n【4】三个真适配器谁带 fetchFavorites');
{
  ok('网易云带 fetchFavorites', typeof netease.fetchFavorites === 'function');
  ok('QQ 音乐没有', typeof qq.fetchFavorites !== 'function');
  ok('酷狗有（但只会抛一句「请粘贴歌单链接」）', typeof kugou.fetchFavorites === 'function');
}

console.log(`\n${'─'.repeat(46)}`);
console.log(`通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
