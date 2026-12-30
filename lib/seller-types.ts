export type ProductInfo={
  id:string|number;product_id:string|number;sku:string|number;offer_id:string;name:string;sources?:{sku:string|number}[];
  currency_code?:string;price?:{currency_code?:string;price:unknown;marketing_seller_price:unknown};
  commissions?:Record<string,unknown>;acquiring?:unknown;
};
export type StockInfo=ProductInfo&{
  cluster_id?:string;cluster_name?:string;warehouse_id?:string;warehouse_name?:string;
  available_stock_count?:unknown;transit_stock_count?:unknown;inbound_replenishment?:unknown;requested_stock_count?:unknown;
};
export type SellerPage={items:ProductInfo[];cursor?:string};
export type ProductList={result:{items:{product_id:string|number}[];last_id?:string}};
export type ReportResult={result:{code:string;status:string;file:string}};
type Clusters=Partial<Record<'cluster_to'|'cluster_from',string|number|{id?:string;name?:string}>>;
export type PostingPage={cursor?:string;next_cursor?:string;has_next?:boolean;postings:(Clusters&{
  posting_number:string;status:string;created_at:string;in_process_at:string;
  financial_data?:Clusters;analytics_data?:Clusters;products:{offer_id:string;sku:unknown;quantity:unknown;name:string}[];
})[]};
