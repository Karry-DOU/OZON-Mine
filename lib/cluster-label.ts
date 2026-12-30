// Keep Ozon names as identifiers for sales, settings and historical shipment plans.
const names:Record<string,string>={
  'Москва, МО и Дальние регионы':'莫斯科',
  'Санкт-Петербург и СЗО':'圣彼得堡',
  'Воронеж':'沃罗涅日','Ростов':'罗斯托夫','Уфа':'乌法',
  'Дальний Восток':'远东','Екатеринбург':'叶卡捷琳堡','Калининград':'加里宁格勒',
  'Казань':'喀山','Краснодар':'克拉斯诺达尔','Красноярск':'克拉斯诺亚尔斯克',
  'Махачкала':'马哈奇卡拉','Невинномысск':'涅温诺梅斯克','Новосибирск':'新西伯利亚',
  'Омск':'鄂木斯克','Оренбург':'奥伦堡','Пермь':'彼尔姆','Самара':'萨马拉',
  'Саратов':'萨拉托夫','Тверь':'特维尔','Тюмень':'秋明','Ярославль':'雅罗斯拉夫尔',
  'Алматы':'阿拉木图','Беларусь':'白俄罗斯','Астана':'阿斯塔纳','Минск':'明斯克',
  'Казахстан':'哈萨克斯坦','Кыргызстан':'吉尔吉斯斯坦','Армения':'亚美尼亚',
  'Узбекистан':'乌兹别克斯坦','Азербайджан':'阿塞拜疆','Бишкек':'比什凯克',
  'Нижний Новгород':'下诺夫哥罗德','Челябинск':'车里雅宾斯克','Волгоград':'伏尔加格勒',
  'Иркутск':'伊尔库茨克','Хабаровск':'哈巴罗夫斯克','Владивосток':'符拉迪沃斯托克',
  'Москва':'莫斯科市','Санкт-Петербург':'圣彼得堡市'
};
export function clusterLabel(raw:string):string {
  return Object.hasOwn(names,raw?.trim())?names[raw.trim()]:raw;
}
export function importCluster(label:string,available:string[]):string{
  if(available.includes(label))return label;
  const matches=[...new Set(available.filter(raw=>clusterLabel(raw)===label))];
  if(matches.length>1)throw new Error('集群名称有多种匹配，请核对店铺和货号');
  return matches[0]??label;
}
