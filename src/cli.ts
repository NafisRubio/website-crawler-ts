import * as process from 'node:process';
import * as crypto from 'node:crypto';
import {JSDOM} from 'jsdom'
import {createClient} from 'redis'
const client = createClient()

const createCacheKey = (data: string) => {
  const hash = crypto.createHash('sha256');
  hash.update(data);
  return hash.digest('hex')
}

const requestAndCache = async (url: string) => {
  const cacheKey = createCacheKey(url)
  const cache = await client.GET(cacheKey)
  if (cache) {
    return cache
  }
  const response = await fetch(url, {
    'headers': {
      'sec-ch-ua': '"Google Chrome";v="125", "Chromium";v="125", "Not.A/Brand";v="24"',
      'cookie': 'XSRF-TOKEN=eyJpdiI6Ik10d2ZxcUdyYm8rcVhweWJla0granc9PSIsInZhbHVlIjoidkNnMHhsL2JOYUprRkUxZk9BS0Rtb0U3N2dxY3BJU1prcTdtdjRWbk5PZVhGa2w1RG1leEV2ckFGQ25Pb3BITXd3bklzSEtPR2ltYlAzNG9xSzA4TDJlSkM0cElKY2RWM3kvK3NoajFnR1VpSDBoenJZLzY2M213RG83WDlOcWYiLCJtYWMiOiIyOTkzNjA1NmNlNGJjNTU1ZWM3MmNlMWIyMjMxNjY0N2E5NWFiZDQwODRmNjgzNDIyZWU2MTFjNTE2NDU4ZThiIn0%3D; app_session=eyJpdiI6IjRWbGhtT3AxOVFES2U4U1pqdEpNQmc9PSIsInZhbHVlIjoiRG1QMjlFNHZNdFhtSHNnOHF5eEtxdFZ3TUZkRTRWMmw2NzVCd3I1emZKb1lzdGNTVUFTQ0d4NVYzNDlkdWZWNUM0SE9EemJFRHVjMkt1UmUyVmUzeGhPanN1Q092QmdYVkhiRnU2N0NIV0hZanVMQ21EUEdibUNJbkJ2R3hKNmEiLCJtYWMiOiIwMGFiMTQzNTk1ZTI5YWQxNTFiYzczMjBiZTg1N2FjZDMxYTVmZTcxMWMwOGYxOTYzZWI3M2M0Y2VkNzE1MDhjIn0%3D',
      'Referer': 'https://morpage.com/products',
    },
    'body': null,
    'method': 'GET'
  });
  const html = await response.text()
  await client.SET(cacheKey, html)
  return html
}

const getProductBasicData = async (url: string) => {
  console.time(`getProductBasicData - url: ${url}`)
  const html = await requestAndCache(url);
  console.timeEnd(`getProductBasicData - url: ${url}`)
  const {document} = new JSDOM(html).window
  const name = document.querySelector('#name')?.getAttribute('value') || ''
  const description = document.querySelector('textarea[name="description"]')?.textContent || ''
  const productImages = Array.from(document.querySelectorAll('.main-content img')).map(img => img.getAttribute('src') || '')
  return {
    name,
    description,
    productImages
  }
}

const getProductPriceData = async (url: string) => {
  console.time(`getProductPriceData - url: ${url}`)
  const html = await requestAndCache(url);
  console.timeEnd(`getProductPriceData - url: ${url}`)
  const {document} = new JSDOM(html).window
  const priceString = document.querySelector('table:not(:first-of-type)')
    ?.querySelector('[placeholder="請輸入價格"]')
    ?.getAttribute('value') || '0'
  let price = Number(priceString)
  const priceDiscountedString = document.querySelector('table:not(:first-of-type)')
    ?.querySelector('[placeholder="請輸入原價"]')
    ?.getAttribute('value') || '0'
  let priceDiscounted = Number(priceDiscountedString)
  if (priceDiscounted) {
    return {
      price: priceDiscounted,
      priceDiscounted: price
    }
  }
  return {
    price,
    priceDiscounted
  }
}

const getProductListPerPage = async (page = 1) => {
  console.time(`getProductListPerPage - page: ${page}`)
  const url = `https://morpage.com/products?page=${page}`;
  const html = await requestAndCache(url);
  console.timeEnd(`getProductListPerPage - page: ${page}`)
  const {document} = new JSDOM(html).window
  let arrayLike = document.querySelectorAll('.table-responsive tr .btn-primary');
  return Array.from(arrayLike)?.map(element => element.getAttribute('href') || '')
}

const getProductData = async (url: string) => {
  const response = await fetch(url)
  const html = await response.text()

}

function getProductUrls(html: string): string[] {
  const {document} = new JSDOM(html).window
  const productElements = document.querySelectorAll('.container.productContent .col-12.col-sm-8.col-md-6.col-lg-4')
  return Array.from(productElements)
    .map(
      element => element.querySelector('a')?.href ?? ''
    )
}

async function fetchProductUrls(): Promise<Set<string>> {
  let page = 1
  const uniqUrls: Set<string> = new Set()
  let keepFetching = true
  while (keepFetching) {
    const response = await getProductListPerPage(page)
    if (response?.length < 15) {
      keepFetching = false
    }
    for (const url of response) {
      uniqUrls.add(url)
    }
    page++
  }
  return uniqUrls;
}

async function main() {
  await client.connect()

  const uniqUrls = await fetchProductUrls();
  const products = []
  for (const url of uniqUrls) {
    const stockUrl = url.replace('edit', 'stock')
    const [productBasicData, productPrices] = await Promise.all(
      [
        getProductBasicData(url),
        getProductPriceData(stockUrl)
      ]
    )
    console.log({
      productBasicData,
      productPrices
    })
    products.push(
      {
       ...productBasicData,
       ...productPrices
      }
    )
  }
  console.log(products)
}

main()
  .then(() => {
    console.log('done')
    process.exit(1)
  })
  .catch((error) => {
    console.error(error)
    process.exit(0)
  })
