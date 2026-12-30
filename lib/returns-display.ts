import type {ReportRow} from './returns';

const phrases:Record<string,string>={
  'ReturnedToOzon':'已退至 Ozon 仓库','На складе Ozon':'已退至 Ozon 仓库',
  'ReceivedBySeller':'卖家已收到','Получен':'已收到','Получена':'已收到',
  'ReturningToSellerByCourier':'将由快递员送回','Привезёт курьер':'将由快递员送回',
  'WaitingShipment':'等待发运','Ожидает отправки':'等待发运',
  'Utilized':'已销毁','Утилизирована':'已销毁','Утилизирован':'已销毁','Утилизировано':'已销毁',
  'В пути':'运输中','Завершено':'已完成','Завершена':'已完成','Готов к выдаче':'待领取','Готова к выдаче':'待领取',
  'В процессе утилизации':'处置中','На сборке':'正在备货','Собрана складом':'仓库已备妥',
  'Курьерская доставка':'快递配送','Самовывоз':'自提','Доступно к продаже':'可销售',
  'Покупатель не забрал заказ':'买家未取件',
  'Покупатель отказался при вручении: товар не подошел':'买家在交付时拒收：商品不合适',
  'Товар не работает / брак':'商品无法正常使用／有瑕疵',
  'Покупатель отменил заказ: нашел дешевле':'买家取消订单：找到了更低的价格',
  'Покупатель отменил заказ':'买家取消订单',
  'Покупатель передумал':'买家改变了主意',
  'Покупатель отменил заказ: не устроил срок доставки':'买家取消订单：不满意配送时效',
  'Товар в неполной комплектации':'商品配件不齐全',
  'Покупатель отказался при вручении: недоволен качеством товара':'买家在交付时拒收：对商品质量不满意',
  'Не удалось доставить заказ':'订单未能送达',
  'Покупатель отказался при вручении: в заказе не тот товар':'买家在交付时拒收：订单中的商品有误',
  'Не подошёл размер':'尺码不合适','Повреждённый товар':'商品破损','Не хватает деталей':'缺少零件',
  'Повреждена упаковка':'包装破损','Не соответствует описанию':'与描述不符',
  'Не тот товар':'商品有误','Не подошёл цвет':'颜色不合适','Не работает':'无法正常使用',
  'Wrong size':'尺码不合适','Damaged item':'商品破损','Missing parts':'缺少零件',
};
const key=(s:string)=>s.trim().toLowerCase().replaceAll('ё','е').replace(/\s+/g,' ');
const lookup=new Map(Object.entries(phrases).map(([a,b])=>[key(a),b]));
export type Lexicon=ReadonlyMap<string,string>;
export const missing='未提供';
export function translateText(raw:string,extra:Lexicon=new Map()):string {
  if(!raw?.trim())return missing;
  return lookup.get(key(raw))??extra.get(raw)??raw;
}
export function rawStatus(row:ReportRow){
  return row.statusLabel||row.statusCode||row.original;
}
export function chineseStatus(row:ReportRow,extra:Lexicon){
  return lookup.get(key(row.statusCode||''))??translateText(rawStatus(row),extra);
}
export function needsTranslation(raw:string) {
  return !!raw && /\p{L}/u.test(raw) && !lookup.has(key(raw)) &&
    (!/\p{Script=Han}/u.test(raw)||/[\p{Script=Cyrillic}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(raw));
}
export const emptyFilters={search:'',status:'',reason:'',barcode:'',box:'',note:'',category:''};
export type Filters=typeof emptyFilters;
export function matchRow(row:ReportRow,filters:Filters,removal:boolean,extra:Lexicon){
  const contains=(value:string,q:string)=>(value||'').toLowerCase().includes(q.trim().toLowerCase());
  const reason=translateText(row.reason,extra),note=translateText(row.customerNote,extra);
  return (!filters.status||chineseStatus(row,extra)===filters.status) &&
    (!filters.reason||reason===filters.reason) && contains(row.returnBarcode,filters.barcode) &&
    contains(row.box,filters.box) && (contains(note,filters.note)||contains(row.customerNote,filters.note)) &&
    (!removal||!filters.category||row.category===filters.category) &&
    [row.number,row.offer,row.sku,row.box,row.returnBarcode,row.posting].some(v=>contains(v,filters.search));
}
