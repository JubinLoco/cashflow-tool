"use client";

import { useState } from "react";
import ForecastSection from "../../forecast/ForecastSection";
import VerifyList from "../../forecast/VerifyList";

export default function ForecastLists({ onChanged }: { onChanged: () => void }) {
  const [salesRefresh, setSalesRefresh] = useState(0);
  const [purchaseRefresh, setPurchaseRefresh] = useState(0);

  return (
    <div className="flex flex-col xl:flex-row gap-10">
      <div className="flex-1 min-w-0 overflow-x-auto">
        <ForecastSection
          title="Sales forecast"
          apiBase="sales"
          categoryField="product_line"
          categoryOptions={["gmax_ci", "residential", "consultancy"]}
          onAdded={() => {
            setSalesRefresh((n) => n + 1);
            onChanged();
          }}
        />
        <VerifyList apiBase="sales" refreshSignal={salesRefresh} />
      </div>
      <div className="flex-1 min-w-0 overflow-x-auto">
        <ForecastSection
          title="Purchase forecast"
          apiBase="purchase"
          categoryField="category"
          onAdded={() => {
            setPurchaseRefresh((n) => n + 1);
            onChanged();
          }}
        />
        <VerifyList apiBase="purchase" refreshSignal={purchaseRefresh} />
      </div>
    </div>
  );
}
