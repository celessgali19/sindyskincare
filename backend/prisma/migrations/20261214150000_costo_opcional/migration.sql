-- Costo opcional: un lote puede entrar sin costo (null) y completarse después desde el panel.
-- AlterTable
ALTER TABLE `inventory_lots` MODIFY `unitCost` DECIMAL(10, 2) NULL;

-- AlterTable
ALTER TABLE `stock_movements` MODIFY `unitCost` DECIMAL(10, 2) NULL;

-- AlterTable
ALTER TABLE `order_item_lots` MODIFY `unitCost` DECIMAL(10, 2) NULL;

-- AlterTable
ALTER TABLE `order_returns` MODIFY `cost` DECIMAL(10, 2) NULL;
