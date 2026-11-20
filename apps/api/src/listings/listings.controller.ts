import { Controller, Get, Param, Query } from '@nestjs/common';
import { ListChefsQuery, ListRestaurantsQuery } from './listing-queries.dto.js';
import { ListingsService } from './listings.service.js';

// Public, read-only. Nobody needs to log in, and nothing here can change data.
@Controller()
export class ListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Get('restaurants')
  listRestaurants(@Query() query: ListRestaurantsQuery) {
    return this.listings.listRestaurants(query);
  }

  @Get('restaurants/:slug')
  getRestaurant(@Param('slug') slug: string) {
    return this.listings.getRestaurant(slug);
  }

  @Get('chefs')
  listChefs(@Query() query: ListChefsQuery) {
    return this.listings.listChefs(query);
  }

  @Get('chefs/:slug')
  getChef(@Param('slug') slug: string) {
    return this.listings.getChef(slug);
  }
}