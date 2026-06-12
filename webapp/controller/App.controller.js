sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox"
], function (Controller, JSONModel, MessageToast, MessageBox) {
  "use strict";

  return Controller.extend("deudoresapp.deudorescpi.controller.App", {

    onInit: function () {
      this._selectedFile = null;

      const oModel = new JSONModel({
        deudores: [],
        importing: false,
        mensaje: "Listo"
      });

      this.getView().setModel(oModel);
      this.onListarDirecto();
    },

    onListarDirecto: async function () {
      const oModel = this.getView().getModel();

      const sSoap = `
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:urn="urn:sap-com:document:sap:rfc:functions">
  <soapenv:Header/>
  <soapenv:Body>
    <urn:Z_RFC_LISTAR_DEUDORES>
      <IV_MAX_ROWS>200</IV_MAX_ROWS>
      <ET_DEUDORES/>
    </urn:Z_RFC_LISTAR_DEUDORES>
  </soapenv:Body>
</soapenv:Envelope>`;

      try {
        oModel.setProperty("/mensaje", "Listando...");

        const response = await fetch("/apim-listar-direct", {
          method: "POST",
          headers: {
            "Content-Type": "text/xml"
          },
          body: sSoap
        });

        const text = await response.text();

        if (!response.ok) {
          throw new Error("HTTP " + response.status + " - " + text);
        }

        const deudores = this._parseListarResponse(text);
        oModel.setProperty("/deudores", deudores);
        oModel.setProperty("/mensaje", deudores.length + " registros cargados");

        MessageToast.show("Listado directo correcto");

      } catch (error) {
        console.error(error);
        oModel.setProperty("/mensaje", "Error al listar");
        MessageBox.error("Error al listar directo:\n" + error.message);
      }
    },

    onFileChange: function (oEvent) {
      const aFiles = oEvent.getParameter("files");

      if (!aFiles || !aFiles.length) {
        this._selectedFile = null;
        return;
      }

      this._selectedFile = aFiles[0];
      this.getView().getModel().setProperty("/mensaje", "Archivo seleccionado: " + this._selectedFile.name);
      MessageToast.show("CSV seleccionado");
    },

    onImportarCsv: async function () {
      if (!this._selectedFile) {
        MessageBox.warning("Primero selecciona un archivo CSV.");
        return;
      }

      const oModel = this.getView().getModel();

      try {
        oModel.setProperty("/importing", true);
        oModel.setProperty("/mensaje", "Leyendo CSV...");

        const csvText = await this._readFileAsText(this._selectedFile);
        const rows = this._parseCsv(csvText);

        if (!rows.length) {
          MessageBox.warning("El CSV no tiene filas para importar.");
          return;
        }

        let ok = 0;
        let fail = 0;
        const errors = [];

        for (let i = 0; i < rows.length; i++) {
          try {
            oModel.setProperty("/mensaje", `Importando ${i + 1} de ${rows.length}...`);
            const result = await this._crearDeudorDirecto(rows[i], i + 1);

            if (result.success) {
              ok++;
            } else {
              fail++;
              errors.push(`Fila ${i + 1}: ${result.message}`);
            }

          } catch (e) {
            fail++;
            errors.push(`Fila ${i + 1}: ${e.message}`);
          }
        }

        await this.onListarDirecto();

        const resumen = `Importación terminada. Correctos: ${ok}. Errores: ${fail}.`;
        oModel.setProperty("/mensaje", resumen);

        if (fail > 0) {
          MessageBox.warning(resumen + "\n\n" + errors.slice(0, 5).join("\n"));
        } else {
          MessageBox.success(resumen);
        }

      } catch (error) {
        console.error(error);
        MessageBox.error("Error al importar CSV:\n" + error.message);

      } finally {
        oModel.setProperty("/importing", false);
      }
    },

    _crearDeudorDirecto: async function (row, index) {
      const idRegistro = this._val(row, "ID_REGISTRO") || String(500000 + index).padStart(20, "0");

      const data = {
        IV_ID_REGISTRO: idRegistro,
        IV_FISCPER: this._val(row, "FISCPER") || "2023001",
        IV_COMP_CODE: this._val(row, "COMP_CODE") || "1000",
        IV_DEBITOR: this._val(row, "DEBITOR") || "",
        IV_GL_ACCOUNT: this._val(row, "GL_ACCOUNT") || "0096001000",
        IV_DOC_CURRCY: this._val(row, "DOC_CURRCY") || "PEN",
        IV_LOC_CURRCY: this._val(row, "LOC_CURRCY") || "PEN",
        IV_DOC_DATE: this._normalizeSoapDate(this._val(row, "DOC_DATE")),
        IV_POSTNG_DATE: this._normalizeSoapDate(this._val(row, "POSTNG_DATE")),
        IV_NETDUEDATE: this._normalizeSoapDate(this._val(row, "NETDUEDATE")),
        IV_DEBIT_LC: this._num(this._val(row, "DEBIT_LC") || "0.00"),
        IV_CREDIT_LC: this._num(this._val(row, "CREDIT_LC") || "0.00"),
        IV_DEBIT_DC: this._num(this._val(row, "DEBIT_DC") || this._val(row, "DEBIT_LC") || "0.00"),
        IV_CREDIT_DC: this._num(this._val(row, "CREDIT_DC") || this._val(row, "CREDIT_LC") || "0.00"),
        IV_ORIGEN: this._val(row, "ORIGEN") || "CSV",
        IV_ESTADO_REPLICA: this._val(row, "ESTADO_REPLICA") || "IMPORTADO",
        IV_ACTIVO: this._val(row, "ACTIVO") || "X"
      };

      const sSoap = `
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:urn="urn:sap-com:document:sap:rfc:functions">
  <soapenv:Header/>
  <soapenv:Body>
    <urn:Z_RFC_CREAR_DEUDOR>
      <IV_ID_REGISTRO>${this._xml(data.IV_ID_REGISTRO)}</IV_ID_REGISTRO>
      <IV_FISCPER>${this._xml(data.IV_FISCPER)}</IV_FISCPER>
      <IV_COMP_CODE>${this._xml(data.IV_COMP_CODE)}</IV_COMP_CODE>
      <IV_DEBITOR>${this._xml(data.IV_DEBITOR)}</IV_DEBITOR>
      <IV_GL_ACCOUNT>${this._xml(data.IV_GL_ACCOUNT)}</IV_GL_ACCOUNT>
      <IV_DOC_CURRCY>${this._xml(data.IV_DOC_CURRCY)}</IV_DOC_CURRCY>
      <IV_LOC_CURRCY>${this._xml(data.IV_LOC_CURRCY)}</IV_LOC_CURRCY>
      <IV_DOC_DATE>${this._xml(data.IV_DOC_DATE)}</IV_DOC_DATE>
      <IV_POSTNG_DATE>${this._xml(data.IV_POSTNG_DATE)}</IV_POSTNG_DATE>
      <IV_NETDUEDATE>${this._xml(data.IV_NETDUEDATE)}</IV_NETDUEDATE>
      <IV_DEBIT_LC>${this._xml(data.IV_DEBIT_LC)}</IV_DEBIT_LC>
      <IV_CREDIT_LC>${this._xml(data.IV_CREDIT_LC)}</IV_CREDIT_LC>
      <IV_DEBIT_DC>${this._xml(data.IV_DEBIT_DC)}</IV_DEBIT_DC>
      <IV_CREDIT_DC>${this._xml(data.IV_CREDIT_DC)}</IV_CREDIT_DC>
      <IV_ORIGEN>${this._xml(data.IV_ORIGEN)}</IV_ORIGEN>
      <IV_ESTADO_REPLICA>${this._xml(data.IV_ESTADO_REPLICA)}</IV_ESTADO_REPLICA>
      <IV_ACTIVO>${this._xml(data.IV_ACTIVO)}</IV_ACTIVO>
    </urn:Z_RFC_CREAR_DEUDOR>
  </soapenv:Body>
</soapenv:Envelope>`;

      const response = await fetch("/apim-crear-direct", {
        method: "POST",
        headers: {
          "Content-Type": "text/xml"
        },
        body: sSoap
      });

      const text = await response.text();

      if (!response.ok) {
        throw new Error("HTTP " + response.status + " - " + text);
      }

      const xml = new DOMParser().parseFromString(text, "text/xml");
      const success = this._getFirstText(xml, "EV_SUCCESS");
      const message = this._getFirstText(xml, "EV_MESSAGE");

      return {
        success: success === "X",
        message: message || text
      };
    },

    _parseListarResponse: function (xmlText) {
      const xml = new DOMParser().parseFromString(xmlText, "text/xml");
      const items = Array.from(xml.getElementsByTagName("item"));

      return items.map((item) => ({
        ID_REGISTRO: this._getChildText(item, "ID_REGISTRO"),
        FISCPER: this._getChildText(item, "FISCPER"),
        COMP_CODE: this._getChildText(item, "COMP_CODE"),
        DEBITOR: this._getChildText(item, "DEBITOR"),
        GL_ACCOUNT: this._getChildText(item, "GL_ACCOUNT"),
        DOC_CURRCY: this._getChildText(item, "DOC_CURRCY"),
        LOC_CURRCY: this._getChildText(item, "LOC_CURRCY"),
        DOC_DATE: this._getChildText(item, "DOC_DATE"),
        POSTNG_DATE: this._getChildText(item, "POSTNG_DATE"),
        NETDUEDATE: this._getChildText(item, "NETDUEDATE"),
        DEBIT_LC: this._getChildText(item, "DEBIT_LC"),
        CREDIT_LC: this._getChildText(item, "CREDIT_LC"),
        DEBIT_DC: this._getChildText(item, "DEBIT_DC"),
        CREDIT_DC: this._getChildText(item, "CREDIT_DC"),
        ORIGEN: this._getChildText(item, "ORIGEN"),
        ESTADO_REPLICA: this._getChildText(item, "ESTADO_REPLICA"),
        ACTIVO: this._getChildText(item, "ACTIVO")
      }));
    },

    _readFileAsText: function (file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = function (e) {
          resolve(e.target.result);
        };

        reader.onerror = function () {
          reject(new Error("No se pudo leer el archivo."));
        };

        reader.readAsText(file, "UTF-8");
      });
    },

    _parseCsv: function (csvText) {
      const lines = csvText
        .replace(/\r/g, "")
        .split("\n")
        .map(line => line.trim())
        .filter(line => line.length > 0);

      if (lines.length < 2) {
        return [];
      }

      const headers = this._parseCsvLine(lines[0]).map(h => h.trim().toUpperCase());

      return lines.slice(1).map(line => {
        const values = this._parseCsvLine(line);
        const obj = {};

        headers.forEach((header, index) => {
          obj[header] = values[index] ? values[index].trim() : "";
        });

        return obj;
      });
    },

    _parseCsvLine: function (line) {
      const result = [];
      let current = "";
      let inQuotes = false;

      for (let i = 0; i < line.length; i++) {
        const char = line[i];

        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === "," && !inQuotes) {
          result.push(current);
          current = "";
        } else {
          current += char;
        }
      }

      result.push(current);
      return result;
    },

    _val: function (row, key) {
      return row[key] || row["IV_" + key] || "";
    },

    _normalizeSoapDate: function (value) {
      if (!value) {
        return "";
      }

      const v = String(value).trim();

      // Ya viene correcto para SOAP ABAP
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        return v;
      }

      // Viene como 20230608
      if (/^\d{8}$/.test(v)) {
        return v.substring(0, 4) + "-" + v.substring(4, 6) + "-" + v.substring(6, 8);
      }

      // Viene como 08.06.2023
      if (/^\d{2}\.\d{2}\.\d{4}$/.test(v)) {
        const parts = v.split(".");
        return parts[2] + "-" + parts[1] + "-" + parts[0];
      }

      return v;
    },

    _num: function (value) {
      if (value === undefined || value === null || value === "") {
        return "0.00";
      }

      return String(value).replace(",", ".");
    },

    _xml: function (value) {
      return String(value === undefined || value === null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
    },

    _getChildText: function (node, tagName) {
      const found = node.getElementsByTagName(tagName);
      return found && found.length ? found[0].textContent : "";
    },

    _getFirstText: function (xml, tagName) {
      const found = xml.getElementsByTagName(tagName);
      return found && found.length ? found[0].textContent : "";
    }

  });
});