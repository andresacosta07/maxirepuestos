/** Starts the download of the order's Excel (the server sets the file name). */
export function downloadOrderXlsx(orderId: string): void {
  const link = document.createElement('a');
  link.href = `/api/purchase-orders/${encodeURIComponent(orderId)}/export.xlsx`;
  link.download = '';
  document.body.append(link);
  link.click();
  link.remove();
}
