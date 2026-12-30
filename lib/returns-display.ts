import type {ReportRow} from './returns';

// Keep separate namespaces: the same word can mean a type, a status or a reason.
export const missing='未提供';
export type Lexicon=ReadonlyMap<string,string>;
export function returnKey(value:unknown){
  return String(value??'').trim().toLowerCase().replaceAll('ё','е')
    .replace(/\s+/g,' ').replace(/\s*([:/])\s*/g,'$1');
}
function dictionary(groups:Record<string,string[]>) {
  const index=new Map<string,string>();
  for(const [label,aliases] of Object.entries(groups)){
    for(const alias of [label,...aliases])index.set(returnKey(alias),label);
  }
  return index;
}
const types=dictionary({
  '顾客退货':['ClientReturn','CustomerReturn','Customer return','Client return','Возврат покупателя','Возврат клиента','Возврат от клиента','Возврат от покупателя','客户退货','买家退货'],
  '取消 / 拒收':['Cancel','Cancellation','Отмена','Невыкуп','Отказ','Отмена заказа','Отказ от получения','取消/拒收'],
  '部分退货':['PartialReturn','Partial return','Частичный возврат'],
  '售后索赔':['Claim','Претензия'],
  'FBO 退货':['FboReturn','FBO return','Возврат FBO'],
  'FBS 退货':['FbsReturn','FBS return','Возврат FBS'],
  '未分类':['Unknown','Unclassified','Не определено','Без категории']
});
// A generic code such as Cancelled can carry a more precise display label.
const detailedStatuses=dictionary({
  '买家已取消':['Отменена покупателем'],
  'Ozon 已驳回':['Отклонена Ozon'],
  '在自提点':['В пункте выдачи']
});
const generalStatuses=dictionary({
  '已退至 Ozon 仓库':['ReturnedToOzon','На складе Ozon','Возвращён на склад Ozon','Возврат на складе Ozon'],
  '退回 Ozon 途中':['MovingToOzon','В пути на склад Ozon','Возвращается на склад Ozon'],
  '卖家已收到':['ReceivedBySeller','Получен','Получена','Получено','Получен(а)','Получен продавцом','Получена продавцом'],
  '退回卖家中':['ReturningToSellerByCourier','ReturningToSellerByPickUpPoint','ReturningToSeller','Привезёт курьер','В пути к продавцу','Возвращается продавцу','Возвращается к продавцу'],
  '等待发运':['WaitingShipment','AwaitingShipment','Ожидает отправки','Ожидает отгрузки'],
  '运输中':['OnTheWay','InTransit','В пути','В дороге'],
  '待领取':['ReadyForPickup','ReadyForPickUpPoint','Готов к выдаче','Готова к выдаче','Готово к выдаче','Готов(а) к выдаче','Ожидает получения'],
  '已销毁':['Utilized','Disposed','Утилизирован','Утилизирована','Утилизировано','Утилизирован(а/о)','Утилизирован(а)'],
  '处置中':['Disposing','В процессе утилизации','На утилизации'],
  '已批准':['Approved','Одобрен','Одобрена','Одобрено'],
  '已拒绝':['CrmRejected','Rejected','Отклонён','Отклонена','Отклонено','Отказано'],
  '已送达':['Delivered','Доставлен','Доставлена','Доставлено'],
  '已送达 Ozon':['DeliveredToOzon','Доставлен в Ozon','Доставлен на склад Ozon'],
  '已取消':['Cancelled','Canceled','Отменён','Отменена','Отменено','Отменён(а)'],
  '已完成':['Completed','Завершён','Завершена','Завершено','Завершен(а/о)','Завершен(а)'],
  '已赔付':['Compensation','Compensated','Компенсация','Компенсирован','Компенсировано'],
  '已创建':['Created','Создан','Создана','Создано'],
  '审核中':['UnderReview','На рассмотрении','На проверке'],
  '处理中':['Processing','В обработке'],
  '已退款':['Refunded','Деньги возвращены','Деньги вернули'],
  '待销毁':['WaitingForDisposal','Ожидает утилизации'],
  '已丢失':['Lost','Утерян','Утеряна','Утеряно'],
  '正在备货':['На сборке'],
  '仓库已备妥':['Собрана складом','Собран складом'],
  '可销售':['Доступно к продаже']
});
const statuses=new Map([...generalStatuses,...detailedStatuses]);
const reasons=dictionary({
  '签收时拒收，商品不合适':['Покупатель отказался при вручении: товар не подошёл'],
  '取消订单，找到更低价':['Покупатель отменил заказ: нашёл дешевле','Нашёл дешевле','Found cheaper','Found a better price'],
  '买家取消订单':['Покупатель отменил заказ','Отмена покупателем','Cancelled by customer','Buyer cancelled the order','CustomerCancelled'],
  '买家未取件':['Покупатель не забрал заказ','Не забрали заказ','Истёк срок хранения','Истёк срок хранения в ПВЗ','Не выкуплен','Невыкуп','Not picked up','Unclaimed','NotPickedUp','Customer did not pick up the order'],
  '取消订单，配送时效不符预期':['Покупатель отменил заказ: не устроил срок доставки','Не устроил срок доставки'],
  '商品故障或瑕疵':['Товар не работает / брак','Товар неисправен','Неисправность','Брак','Бракованный товар','Товар с браком','Defective','Defective item','Defective product','Faulty item'],
  '买家改变主意':['Покупатель передумал','Передумал','Передумал покупать','Товар больше не нужен','Покупатель отменил заказ: передумал','Changed mind','Changed my mind','Buyer changed mind','Buyer changed their mind','Customer changed their mind','ChangedMind','No longer needed'],
  '签收时拒收，不满意商品质量':['Покупатель отказался при вручении: недоволен качеством товара'],
  '包装与商品受损':['Упаковка и товар повреждены','Товар и упаковка повреждены','Damaged item and packaging'],
  '买家反馈疑似假货':['Товар поддельный','Подделка','Товар не оригинальный','Товар неоригинальный','Подозрение на подделку товара','Подозрение на подделку','Подозрение на контрафакт','Counterfeit','Suspected counterfeit','Fake product','Counterfeit item'],
  '签收时拒收，商品不符':['Покупатель отказался при вручении: в заказе не тот товар'],
  '无法配送':['Не удалось доставить заказ','Не удалось доставить','Delivery failed','Undeliverable'],
  '尺码不合适':['Не подошёл размер','Покупатель отказался при вручении: не подошёл размер','Размер не подошёл','Не подходит размер','Не подошёл по размеру','Не подошёл размер товара','Не тот размер','Товар не подошёл по размеру','Wrong size','Size does not fit','Does not fit','WrongSize','Too small','Too large'],
  '颜色不合适':['Не подошёл цвет','Покупатель отказался при вручении: не подошёл цвет','Цвет не подошёл','Не тот цвет','Не понравился цвет','Не подходит цвет','Wrong color','Wrong colour','WrongColor','Color mismatch'],
  '款式不合适':['Не подошёл фасон','Не подошла модель','Не подошёл стиль','Не понравился фасон','Не подходит фасон','Wrong style','Style does not fit','WrongStyle'],
  '商品不合适':['Товар не подошёл','Не подошёл товар','Не подошло','Не понравился товар','Item unsuitable','Unsuitable product'],
  '商品破损':['Повреждённый товар','Товар повреждён','Повреждение товара','Повреждён товар','Товар пришёл повреждённым','Товар повреждён при доставке','Товар разбит','Damaged item','Item damaged','Product damaged','Damaged product','Damaged','DamagedItem','Damaged in transit'],
  '包装破损':['Повреждена упаковка','Упаковка повреждена','Повреждение упаковки','Повреждённая упаковка','Damaged packaging','Packaging damaged','DamagedPackaging'],
  '配件缺失':['Товар в неполной комплектации','Неполная комплектация','Не хватает деталей','Не хватает комплектующих','Не хватает аксессуаров','Отсутствуют комплектующие','Некомплект','Missing parts','Missing accessories','MissingParts','Incomplete set'],
  '与描述不符':['Не соответствует описанию','Товар не соответствует описанию','Не соответствует фото','Товар отличается от описания','Not as described','NotAsDescribed','Item not as described','Does not match description'],
  '发错货':['Не тот товар','В заказе не тот товар','Прислали не тот товар','Пришёл не тот товар','Доставлен другой товар','Пересорт','Wrong item','WrongItem','Wrong product','Wrong item sent','Received wrong item'],
  '配送延迟':['Доставка задерживается','Задержка доставки','Задержка в доставке','Срок доставки нарушен','Долгая доставка','Заказ опоздал','Покупатель отменил заказ: задержка доставки','Delivery delayed','Delivery delay','Late delivery','DelayedDelivery'],
  '配送丢失':['Заказ потерян','Заказ утерян','Утерян при доставке','Потерян при доставке','Товар потерян','Товар утерян','Посылка потеряна','Lost in transit','Lost shipment','Delivery lost','Package lost','Lost package','LostInTransit'],
  '重复下单':['Повторный заказ','Дублирующий заказ','Покупатель отменил заказ: повторный заказ','Заказ оформлен дважды','Случайно заказал дважды','Заказал дважды','Дубль заказа','Duplicate order','DuplicateOrder','Ordered twice'],
  '误下单':['Ошибочно оформил заказ','Заказал по ошибке','Ошибка при оформлении заказа','Ordered by mistake','Accidental order'],
  '质量问题':['Проблемы с качеством','Плохое качество','Низкое качество','Некачественный товар','Недоволен качеством товара','Не устроило качество','Quality issue','Poor quality','Quality problem','QualityIssue'],
  '无法正常使用':['Не работает','Does not work','Not working'],
  '买家拒收':['Покупатель отказался при вручении','Отказ покупателя','Отказ при получении','Refused delivery','Customer refused'],
  '商品缺货':['Нет в наличии','Товара нет в наличии','Out of stock'],
  '其他原因':['Другое','Другая причина','Other','Other reason']
});

const other=dictionary({'快递配送':['Курьерская доставка'],'自提':['Самовывоз']});
const lookup=new Map([...other,...types,...statuses,...reasons]);
function resolve(index:Lexicon,value:unknown,extra?:Lexicon,fallback=missing){
  const text=String(value??'');
  return text.trim()?index.get(returnKey(text))??extra?.get(text)??text.trim():fallback;
}
export const returnType=(value:unknown)=>resolve(types,value,undefined,'未分类');
export const returnStatus=(value:unknown,extra?:Lexicon)=>resolve(statuses,value,extra);
export const returnReason=(value:unknown,extra?:Lexicon)=>resolve(reasons,value,extra);
export const translateText=(value:string,extra?:Lexicon)=>resolve(lookup,value,extra);
export function rawStatus(row:ReportRow){
  return row.statusLabel?.trim()?row.statusLabel:row.statusCode||row.original;
}
export function chineseStatus(row:ReportRow,extra:Lexicon){
  return detailedStatuses.get(returnKey(row.statusLabel))??
    statuses.get(returnKey(row.statusCode))??returnStatus(rawStatus(row),extra);
}
export function needsTranslation(raw:string) {
  return !!raw && /\p{L}/u.test(raw) && !lookup.has(returnKey(raw)) &&
    (!/\p{Script=Han}/u.test(raw)||/[\p{Script=Cyrillic}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(raw));
}

export const returnFields=['type','status','reason'] as const;
export type ReturnField=typeof returnFields[number];
type Tags=Record<ReturnField,string>;
export const emptyTags:Tags={type:'',status:'',reason:''};

// Input has already been scoped by period, store, product and free-text filters.
// Keep the newest choice first when a change invalidates an older combination.
export function returnFacets<T extends Tags>(records:T[],requested:Tags,changed?:ReturnField){
  const selected={...emptyTags};
  let rows=records;
  const order=changed?[changed,...returnFields.filter(field=>field!==changed)]:returnFields;
  for(const field of order){
    if(!requested[field])continue;
    const compatible=rows.filter(row=>row[field]===requested[field]);
    if(compatible.length){
      selected[field]=requested[field];
      rows=compatible;
    }
  }
  const counts={type:new Map<string,number>(),status:new Map<string,number>(),reason:new Map<string,number>()};
  const breakdown:T[]=[];
  for(const row of records){
    const type=!selected.type||row.type===selected.type;
    const status=!selected.status||row.status===selected.status;
    const reason=!selected.reason||row.reason===selected.reason;
    if(status&&reason)increment(counts.type,row.type);
    if(type&&reason)increment(counts.status,row.status);
    // The chart keeps the comparison set when a reason is drilled into.
    if(type&&status){
      increment(counts.reason,row.reason);
      breakdown.push(row);
    }
  }
  return {selected,rows,breakdown,choices:{
    type:options(counts.type),status:options(counts.status),reason:options(counts.reason)
  }};
}
function increment(counts:Map<string,number>,label:string){
  counts.set(label,(counts.get(label)??0)+1);
}
function options(counts:Map<string,number>){
  return [...counts].sort(([a],[b])=>a.localeCompare(b,'zh-CN'));
}

export const returnDisplay={returnKey,returnType,returnStatus,returnReason,returnFacets,emptyTags};
export const emptyFilters={...emptyTags,search:'',barcode:'',box:'',note:'',category:'',removalStatus:''};
export type Filters=typeof emptyFilters;

export function reportFacets(rows:ReportRow[],filters:Filters,removal:boolean,extra:Lexicon){
  const search=returnKey(filters.search),barcode=returnKey(filters.barcode);
  const box=returnKey(filters.box),note=returnKey(filters.note);
  const records=rows.flatMap(row=>{
    if((removal&&filters.category&&row.category!==filters.category)||
      !returnKey(row.box).includes(box)||!returnKey(row.returnBarcode).includes(barcode)||
      (note&&![row.customerNote,translateText(row.customerNote,extra)].some(s=>returnKey(s).includes(note))))return [];
    const type=removal?'':returnType(row.returnType);
    const status=chineseStatus(row,extra),reason=removal?'':returnReason(row.reason,extra);
    if(search&&![row.number,row.offer,row.sku,row.productName,row.storeName,row.box,row.returnBarcode,row.posting,
      row.returnType,row.original,row.rawReason,row.reason,row.customerNote,type,status,reason].some(v=>returnKey(v).includes(search)))return [];
    return [{row,type,status,reason,quantity:row.quantity}];
  });
  return returnFacets(records,removal?{...emptyTags,status:filters.removalStatus}:filters);
}
