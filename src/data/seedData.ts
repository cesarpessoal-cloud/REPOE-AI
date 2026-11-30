import {
  FuelRecord,
  FuelReferencePrices,
  PantryItem,
  PriceRecord,
  Vehicle,
} from '../types';
import { addDaysISO, getTodayISO } from '../utils/dates';

export function createDefaultVehicles(): Vehicle[] {
  return [
    { id: 'veh-clio', name: 'Renault Clio', plate: '' },
    { id: 'veh-fastback', name: 'Fiat Fastback', plate: '' },
  ];
}

export function createSeedItems(todayISO: string = getTodayISO()): PantryItem[] {
  const d = (offsetDays: number) => addDaysISO(todayISO, offsetDays);

  return [
    {
      id: 'item-leite',
      name: 'Leite integral',
      category: 'Bebidas',
      currentQuantity: 0,
      lastPurchaseQuantity: 6,
      unit: 'L',
      lastPurchaseDate: d(-10),
      warningMarginDays: 2,
      initialEstimatedDays: 10,
      manuallyOutOfStock: true,
      referencePrice: 4.59,
      lastPaidPrice: 5.89,
      history: [
        { id: 'h-leite-1', date: d(-30), quantity: 6, type: 'purchase' },
        { id: 'h-leite-2', date: d(-20), quantity: 6, type: 'purchase' },
        { id: 'h-leite-3', date: d(-10), quantity: 6, type: 'purchase' },
        { id: 'h-leite-4', date: d(0), quantity: 0, type: 'finished' },
      ],
    },
    {
      id: 'item-cafe',
      name: 'Café em pó (500g)',
      category: 'Mercearia',
      currentQuantity: 1,
      lastPurchaseQuantity: 1,
      unit: 'pct',
      lastPurchaseDate: d(-14),
      warningMarginDays: 3,
      initialEstimatedDays: 14,
      manuallyOutOfStock: false,
      referencePrice: 17.9,
      lastPaidPrice: 21.5,
      history: [
        { id: 'h-cafe-1', date: d(-42), quantity: 1, type: 'purchase' },
        { id: 'h-cafe-2', date: d(-28), quantity: 1, type: 'purchase' },
        { id: 'h-cafe-3', date: d(-14), quantity: 1, type: 'purchase' },
      ],
    },
    {
      id: 'item-papel',
      name: 'Papel higiênico (12 un)',
      category: 'Higiene',
      currentQuantity: 1,
      lastPurchaseQuantity: 1,
      unit: 'pct',
      lastPurchaseDate: d(-18),
      warningMarginDays: 3,
      initialEstimatedDays: 19,
      manuallyOutOfStock: false,
      referencePrice: 18.5,
      lastPaidPrice: 19.9,
      history: [
        { id: 'h-papel-1', date: d(-56), quantity: 1, type: 'purchase' },
        { id: 'h-papel-2', date: d(-37), quantity: 1, type: 'purchase' },
        { id: 'h-papel-3', date: d(-18), quantity: 1, type: 'purchase' },
      ],
    },
    {
      id: 'item-detergente',
      name: 'Detergente líquido',
      category: 'Limpeza',
      currentQuantity: 2,
      lastPurchaseQuantity: 2,
      unit: 'un',
      lastPurchaseDate: d(-16),
      warningMarginDays: 3,
      initialEstimatedDays: 18,
      manuallyOutOfStock: false,
      referencePrice: 2.59,
      lastPaidPrice: 2.39,
      history: [
        { id: 'h-det-1', date: d(-34), quantity: 2, type: 'purchase' },
        { id: 'h-det-2', date: d(-16), quantity: 2, type: 'purchase' },
      ],
    },
    {
      id: 'item-feijao',
      name: 'Feijão carioca',
      category: 'Mercearia',
      currentQuantity: 2,
      lastPurchaseQuantity: 2,
      unit: 'kg',
      lastPurchaseDate: d(-17),
      warningMarginDays: 3,
      initialEstimatedDays: 20,
      manuallyOutOfStock: false,
      referencePrice: 6.79,
      lastPaidPrice: 6.79,
      history: [
        { id: 'h-fei-1', date: d(-37), quantity: 2, type: 'purchase' },
        { id: 'h-fei-2', date: d(-17), quantity: 2, type: 'purchase' },
      ],
    },
    {
      id: 'item-acucar',
      name: 'Açúcar refinado',
      category: 'Mercearia',
      currentQuantity: 1,
      lastPurchaseQuantity: 1,
      unit: 'kg',
      lastPurchaseDate: d(-8),
      warningMarginDays: 3,
      initialEstimatedDays: 24,
      manuallyOutOfStock: false,
      referencePrice: 4.49,
      lastPaidPrice: 4.89,
      history: [
        { id: 'h-acu-1', date: d(-32), quantity: 1, type: 'purchase' },
        { id: 'h-acu-2', date: d(-8), quantity: 1, type: 'purchase' },
      ],
    },
    {
      id: 'item-arroz',
      name: 'Arroz tipo 1 (5kg)',
      category: 'Mercearia',
      currentQuantity: 1,
      lastPurchaseQuantity: 1,
      unit: 'pct',
      lastPurchaseDate: d(-10),
      warningMarginDays: 5,
      initialEstimatedDays: 35,
      manuallyOutOfStock: false,
      referencePrice: 26.9,
      lastPaidPrice: 31.4,
      history: [
        { id: 'h-arr-1', date: d(-45), quantity: 1, type: 'purchase' },
        { id: 'h-arr-2', date: d(-10), quantity: 1, type: 'purchase' },
      ],
    },
    {
      id: 'item-oleo',
      name: 'Óleo de soja',
      category: 'Mercearia',
      currentQuantity: 2,
      lastPurchaseQuantity: 2,
      unit: 'un',
      lastPurchaseDate: d(-5),
      warningMarginDays: 3,
      initialEstimatedDays: 30,
      manuallyOutOfStock: false,
      referencePrice: 6.29,
      lastPaidPrice: 6.29,
      history: [{ id: 'h-oleo-1', date: d(-5), quantity: 2, type: 'purchase' }],
    },
  ];
}

export function createSeedPriceRecords(
  todayISO: string = getTodayISO()
): PriceRecord[] {
  const d = (offsetDays: number) => addDaysISO(todayISO, offsetDays);

  return [
    // Leite integral
    {
      id: 'pr-leite-1',
      itemId: 'item-leite',
      marketName: 'Atacadão Central',
      unitPrice: 4.59,
      quantity: 6,
      date: d(-20),
    },
    {
      id: 'pr-leite-2',
      itemId: 'item-leite',
      marketName: 'Mercado da Vila',
      unitPrice: 5.89,
      quantity: 6,
      date: d(-10),
    },
    // Café em pó
    {
      id: 'pr-cafe-1',
      itemId: 'item-cafe',
      marketName: 'Atacadão Central',
      unitPrice: 17.9,
      quantity: 1,
      date: d(-28),
    },
    {
      id: 'pr-cafe-2',
      itemId: 'item-cafe',
      marketName: 'Mercado da Vila',
      unitPrice: 21.5,
      quantity: 1,
      date: d(-14),
    },
    // Papel higiênico
    {
      id: 'pr-papel-1',
      itemId: 'item-papel',
      marketName: 'Atacadão Central',
      unitPrice: 18.5,
      quantity: 1,
      date: d(-37),
    },
    {
      id: 'pr-papel-2',
      itemId: 'item-papel',
      marketName: 'Mercado da Vila',
      unitPrice: 22.9,
      quantity: 1,
      date: d(-18),
    },
    // Detergente líquido
    {
      id: 'pr-det-1',
      itemId: 'item-detergente',
      marketName: 'Atacadão Central',
      unitPrice: 2.39,
      quantity: 2,
      date: d(-34),
    },
    {
      id: 'pr-det-2',
      itemId: 'item-detergente',
      marketName: 'Mercado da Vila',
      unitPrice: 3.19,
      quantity: 2,
      date: d(-16),
    },
    // Feijão carioca
    {
      id: 'pr-fei-1',
      itemId: 'item-feijao',
      marketName: 'Atacadão Central',
      unitPrice: 6.79,
      quantity: 2,
      date: d(-37),
    },
    {
      id: 'pr-fei-2',
      itemId: 'item-feijao',
      marketName: 'Mercado da Vila',
      unitPrice: 8.49,
      quantity: 2,
      date: d(-17),
    },
    // Arroz 5kg
    {
      id: 'pr-arr-1',
      itemId: 'item-arroz',
      marketName: 'Atacadão Central',
      unitPrice: 26.9,
      quantity: 1,
      date: d(-45),
    },
    {
      id: 'pr-arr-2',
      itemId: 'item-arroz',
      marketName: 'Mercado da Vila',
      unitPrice: 31.4,
      quantity: 1,
      date: d(-10),
    },
  ];
}

export function createSeedFuelRecords(
  todayISO: string = getTodayISO()
): FuelRecord[] {
  const d = (offsetDays: number) => addDaysISO(todayISO, offsetDays);

  return [
    {
      id: 'fuel-seed-1',
      date: d(-24),
      stationName: 'Posto Shell Avenida',
      fuelType: 'Gasolina Comum',
      pricePerLiter: 5.79,
      liters: 40,
      totalAmount: 231.6,
      odometerKm: 82150,
      vehicleId: 'veh-clio',
      vehicleName: 'Renault Clio',
    },
    {
      id: 'fuel-seed-2',
      date: d(-12),
      stationName: 'Auto Posto Brasil',
      fuelType: 'Etanol',
      pricePerLiter: 3.74,
      liters: 38.5,
      totalAmount: 143.99,
      odometerKm: 18420,
      vehicleId: 'veh-fastback',
      vehicleName: 'Fiat Fastback',
    },
    {
      id: 'fuel-seed-3',
      date: d(-3),
      stationName: 'Posto Ipiranga Centro',
      fuelType: 'Gasolina Comum',
      pricePerLiter: 5.99,
      liters: 35,
      totalAmount: 209.65,
      odometerKm: 82560,
      vehicleId: 'veh-clio',
      vehicleName: 'Renault Clio',
    },
  ];
}

export function createSeedFuelReferencePrices(): FuelReferencePrices {
  return {
    'Gasolina Comum': 5.79,
    'Gasolina Aditivada': 5.99,
    Etanol: 3.74,
    Diesel: 5.95,
  };
}
